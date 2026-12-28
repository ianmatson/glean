// The same wire format is read by offline restores, browser sync and the
// Worker. Keep this module independent of IndexedDB and the UI runtime.
import { CLOUD_LIMIT } from './cloud-usage.ts';
import { HISTORY, mergeAttempts } from './recall-history.ts';
import { LEVELS, type Attempt, type Checked, type Clip, type Item, type Language, type Lesson, type Line, type MediaRef, type Origin, type Pass } from './types.ts';

/** What a backup may hold. Anything added to the library must fit these. */
export const IMAGE_TYPE = /^image\/(jpeg|png|webp|gif)$/;
export const SOUND_TYPE = /^(audio\/[\w.+-]+|video\/(mp4|webm))$/;
export const LARGEST_FILE = 256 * 1024 * 1024;

export const SAMPLE_ASSET = /^\/(animals|table)\/[a-z]+\.(jpg|wav)$/;

const MB = 1024 * 1024;

// Checked against the sizes a zip declares, before anything is expanded.
// fflate never writes past the declared size, so these hold for a lying file too.
export const LIMITS = { total: 1024 * MB, library: 32 * MB, file: LARGEST_FILE, files: 20_000, ratio: 25 };

export type Rows = {
  languages: Language[];
  lessons: Lesson[];
  items: Item[];
  clips: Clip[];
};

export function references({ lessons, items, clips }: Rows) {
  return [...lessons.flatMap((lesson) => lesson.photos ?? []), ...items.map((item) => item.image), ...clips.map((clip) => clip.media)]
    .flatMap(ref => ref?.kind === 'blob' ? [ref.id] : []);
}

interface Media {
  id: string;
  type: string;
  sha256: string;
  data: Uint8Array;
}
export type Backup = Rows & { media: Map<string, Media> };

export class BackupError extends Error {}
export const bad = (what: string) => new BackupError(`This backup is damaged (${what}). Nothing was changed.`);

export async function sha256(data: BufferSource): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export const BLOCK = 4 * 1024 * 1024;
export const validHash = (hash: unknown): hash is string => typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash);
export class SyncError extends Error {
  override name = 'SyncError';
  readonly status: number;
  constructor(status: number) { super('Sync request failed'); this.status = status; }
}

export interface FileInfo {
  id: string;
  type: string;
  size: number;
  hashes: string[];
}

export interface Manifest {
  version: 1;
  rows: Rows;
  files: FileInfo[];
}

export type Raw = Record<string, unknown>;
const text = (row: Raw, key: string, max = 100_000) => {
  const value = row[key];
  if (typeof value !== 'string' || value.length > max) throw bad(key);
  return value;
};
const id = (row: Raw, key: string) => {
  const value = text(row, key, 200);
  if (!/^[\w-]+$/.test(value)) throw bad(key);
  return value;
};
const count = (row: Raw, key: string) => {
  const value = row[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw bad(key);
  return value;
};
const base = (row: Raw) => ({ id: id(row, 'id'), createdAt: count(row, 'createdAt'), updatedAt: count(row, 'updatedAt') });
const rows = (body: Raw, key: string): Raw[] => {
  const value = body[key];
  if (!Array.isArray(value) || value.some((row) => !row || typeof row !== 'object')) throw bad(key);
  if (new Set(value.map((row: Raw) => row.id)).size !== value.length) throw bad(`repeated ${key}`);
  return value as Raw[];
};

const list = (row: Raw, key: string, most = 20_000): Raw[] => {
  const value = row[key];
  if (!Array.isArray(value) || value.length > most || value.some((entry) => !entry || typeof entry !== 'object')) throw bad(key);
  return value as Raw[];
};
const maybe = (row: Raw, key: string) => (row[key] === null ? null : count(row, key));
/** Newer fields are only there when someone used them. */
const optional = <K extends string, V>(row: Raw, key: K, read: () => V) => (row[key] === undefined ? {} : { [key]: read() }) as { [P in K]?: V };

const readPass = (row: Raw): Pass => ({ id: id(row, 'id'), name: text(row, 'name') });
const readChecked = (row: Raw): Checked => ({ text: text(row, 'text'), at: count(row, 'at') });
function readRecall(row: Raw): Attempt[] {
  const seen = new Set<string>();
  const counts = { listen: 0, say: 0 };
  const attempts = list(row, 'recall', HISTORY * 2).map((entry): Attempt => {
    const key = id(entry, 'id');
    const { direction, grade, state } = entry;
    const revision = text(entry, 'revision', 16);
    const at = count(entry, 'at');
    const due = count(entry, 'due');
    const stability = count(entry, 'stability');
    const difficulty = count(entry, 'difficulty');
    if (seen.has(key) || !/^[0-9a-f]{16}$/.test(revision)
      || (direction !== 'listen' && direction !== 'say') || counts[direction] >= HISTORY
      || (grade !== 'again' && grade !== 'hard' && grade !== 'good')
      || (state !== 1 && state !== 2 && state !== 3)
      || !Number.isInteger(at) || at <= 0 || !Number.isInteger(due) || due <= at || due > 8e15
      || stability < 0.001 || stability > 36500 || difficulty < 1 || difficulty > 10) throw bad('recall');
    seen.add(key);
    counts[direction]++;
    return { id: key, at, revision, direction, grade, due, stability, difficulty, state };
  });
  return mergeAttempts(attempts) ?? [];
}
const readOrigin = (row: Raw): Origin => ({ itemId: id(row, 'itemId'), lineId: id(row, 'lineId'), at: maybe(row, 'at'), context: text(row, 'context') });
const readLine = (row: Raw): Line => {
  const words = text(row, 'text');
  const marks = list(row, 'marks').map((mark) => {
    const [from, to] = [count(mark, 'from'), count(mark, 'to')];
    if (!Number.isInteger(from) || !Number.isInteger(to) || from >= to || to > words.length) throw bad('marks');
    return { id: id(mark, 'id'), from, to, ...optional(mark, 'itemId', () => id(mark, 'itemId')) };
  });
  return { id: id(row, 'id'), at: maybe(row, 'at'), text: words, checkedAt: maybe(row, 'checkedAt'), marks };
};

export async function checkBackup(body: Raw, files: Record<string, Uint8Array>): Promise<Backup> {
  const media = new Map<string, Media>();
  for (const row of rows(body, 'media')) {
    const entry = { id: id(row, 'id'), type: text(row, 'type', 100), sha256: text(row, 'sha256', 64), data: files[`media/${id(row, 'id')}`]! };
    if (!entry.data || entry.data.length > LIMITS.file || !(IMAGE_TYPE.test(entry.type) || SOUND_TYPE.test(entry.type))) throw bad('media');
    if ((await sha256(entry.data as Uint8Array<ArrayBuffer>)) !== entry.sha256) throw bad('a picture or recording has changed');
    media.set(entry.id, entry);
  }
  return { ...checkRows(body, media), media };
}

/** The library graph is identical in an archive and in a sync revision. File
 * hashes are checked separately, before either source becomes visible. */
export function checkRows(body: Raw, media: ReadonlyMap<string, { type: string }>): Rows {
  // Each file belongs to one picture or recording; deleting one must not break another.
  const claimed = new Set<string>();
  const refer = (value: unknown, allowed: RegExp): MediaRef => {
    const ref = (value ?? {}) as Raw;
    if (ref.kind === 'asset' && SAMPLE_ASSET.test(text(ref, 'path', 100))) return { kind: 'asset', path: ref.path as string };
    if (ref.kind !== 'blob' || !allowed.test(media.get(id(ref, 'id'))?.type ?? '')) throw bad('media');
    if (claimed.has(ref.id as string)) throw bad('repeated media');
    claimed.add(ref.id as string);
    return { kind: 'blob', id: ref.id as string };
  };

  const languages = rows(body, 'languages').map((row): Language => ({ ...base(row), name: text(row, 'name'), sample: row.sample === true }));
  const languageIds = new Set(languages.map((language) => language.id));
  const lessons = rows(body, 'lessons').map((row): Lesson => {
    const level = LEVELS.find((candidate) => candidate.id === row.level)?.id;
    if (!level || !languageIds.has(id(row, 'languageId')) || !Array.isArray(row.table)) throw bad('lessons');
    return {
      ...base(row), languageId: row.languageId as string, title: text(row, 'title'), level, table: row.table as string[], sample: row.sample === true,
      ...optional(row, 'about', () => text(row, 'about')),
      ...optional(row, 'photos', () => list(row, 'photos', 500).map((photo) => refer(photo, IMAGE_TYPE))),
      ...optional(row, 'passes', () => list(row, 'passes', 200).map(readPass)),
      ...optional(row, 'speaker', () => text(row, 'speaker')),
      ...optional(row, 'idea', () => id(row, 'idea')),
    };
  });
  const lessonIds = new Set(lessons.map((lesson) => lesson.id));
  const items = rows(body, 'items').map((row): Item => {
    if (!lessonIds.has(id(row, 'lessonId')) || (row.kind !== undefined && row.kind !== 'telling')) throw bad('items');
    return {
      ...base(row), lessonId: row.lessonId as string, order: count(row, 'order'),
      cue: text(row, 'cue'), expression: text(row, 'expression'), note: text(row, 'note'),
      image: row.image === null ? null : refer(row.image, IMAGE_TYPE),
      flagged: row.flagged === true, mainClipId: row.mainClipId === null ? null : id(row, 'mainClipId'),
      right: count(row, 'right'), missed: count(row, 'missed'),
      ...optional(row, 'recall', () => readRecall(row)),
      ...optional(row, 'checked', () => (row.checked === null ? null : readChecked(row.checked as Raw))),
      ...optional(row, 'kind', () => 'telling' as const),
      ...optional(row, 'lines', () => list(row, 'lines').map(readLine)),
      ...optional(row, 'stepId', () => id(row, 'stepId')),
      ...optional(row, 'passId', () => id(row, 'passId')),
      ...optional(row, 'origin', () => readOrigin(row.origin as Raw)),
    };
  });
  // Another telling of a step means nothing without the step and the pass it belongs to.
  const steps = new Map(items.filter((item) => !item.stepId).map((item) => [item.id, item.lessonId]));
  const passes = new Set(lessons.flatMap((lesson) => (lesson.passes ?? []).map((pass) => `${lesson.id}/${pass.id}`)));
  if (items.some((item) => !item.stepId !== !item.passId || (item.stepId && (steps.get(item.stepId) !== item.lessonId || !passes.has(`${item.lessonId}/${item.passId}`))))) throw bad('steps');
  const homes = new Map(items.map((item) => [item.id, item.lessonId]));
  const clips = rows(body, 'clips').map((row): Clip => {
    const source = (['recorded', 'imported', 'sample'] as const).find((candidate) => candidate === row.source);
    if (!source || !homes.has(id(row, 'itemId'))) throw bad('clips');
    return { ...base(row), itemId: row.itemId as string, media: refer(row.media, SOUND_TYPE), source, seconds: row.seconds === null ? null : count(row, 'seconds') };
  });
  const owners = new Map(clips.map((clip) => [clip.id, clip.itemId]));
  if (lessons.some(({ id: lessonId, table }) => new Set(table).size !== table.length || table.some((entry) => homes.get(entry) !== lessonId))) throw bad('table');
  if (items.some((item) => item.mainClipId && owners.get(item.mainClipId) !== item.id)) throw bad('chosen recording');
  if ([...media.keys()].some((key) => !claimed.has(key))) throw bad('unused media');
  return { languages, lessons, items, clips };
}

/** Treat a cloud manifest like an imported backup. The only asset paths
 * accepted by checkRows are the bundled public examples. */
export function checked(input: Manifest): Manifest {
  if (input.version !== 1 || !Array.isArray(input.files)) throw new Error('Unknown sync format');
  let size = 0;
  const files = input.files.map(({ id, type, size: bytes, hashes }) => {
    if (typeof id !== 'string' || !/^[\w-]{1,200}$/.test(id) || id.startsWith('draft-')
      || typeof type !== 'string' || type.length > 100 || !(SOUND_TYPE.test(type) || IMAGE_TYPE.test(type))
      || !Number.isSafeInteger(bytes) || bytes <= 0 || bytes > LIMITS.file
      || !Array.isArray(hashes) || hashes.length !== Math.ceil(bytes / BLOCK) || !hashes.every(validHash)) throw new Error('Invalid media');
    size += bytes;
    return { id, type, size: bytes, hashes };
  }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (size > CLOUD_LIMIT || files.reduce((sum, file) => sum + file.hashes.length, 0) > 24_000) throw new SyncError(413);
  const media = new Map(files.map(file => [file.id, file]));
  if (media.size !== files.length) throw new Error('Repeated file');
  return { version: 1, rows: checkRows(input.rows, media), files };
}

export async function parseManifest(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let length = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((length += value.byteLength) > LIMITS.library) {
      await reader.cancel();
      throw new SyncError(413);
    }
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode()) as Manifest;
}
