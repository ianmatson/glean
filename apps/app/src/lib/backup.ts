import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { readOne, type Change } from './db';
import { IMAGE_TYPE, LARGEST_FILE, SOUND_TYPE } from './files';
import { newId, type Library } from './library.svelte';
import { HISTORY, mergeAttempts } from './recall-history';
import { SAMPLE_ASSET } from './sample';
import { LEVELS, type Attempt, type Checked, type Clip, type Item, type Language, type Lesson, type Line, type MediaRef, type Origin, type Pass } from './types';

const FORMAT = 'glean-backup';
/** 2 adds routines told several ways, story transcripts and checked writing. Version 1 files open as they always did. */
const VERSION = 2;
const MB = 1024 * 1024;

// Checked against the sizes a zip declares, before anything is expanded.
// fflate never writes past the declared size, so these hold for a lying file too.
export const LIMITS = { total: 1024 * MB, library: 32 * MB, file: LARGEST_FILE, files: 20_000, ratio: 25 };

interface Rows {
  languages: Language[];
  lessons: Lesson[];
  items: Item[];
  clips: Clip[];
}
interface Media {
  id: string;
  type: string;
  sha256: string;
  data: Uint8Array;
}
export type Backup = Rows & { media: Map<string, Media> };

export class BackupError extends Error {}
const bad = (what: string) => new BackupError(`This backup is damaged (${what}). Nothing was changed.`);

export async function sha256(data: BufferSource): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Writing

/** One lesson with all that belongs to it, or everything there is, down to a language without lessons. */
export async function gather(library: Rows, lessonId?: string, read = readOne, most = { bytes: Infinity, files: Infinity }): Promise<Backup> {
  const chosen = library.lessons.filter((lesson) => !lessonId || lesson.id === lessonId);
  const lessonIds = new Set(chosen.map((lesson) => lesson.id));
  const languageIds = new Set(chosen.map((lesson) => lesson.languageId));
  const languages = library.languages.filter((language) => !lessonId || languageIds.has(language.id));
  const kept = library.items.filter((item) => lessonIds.has(item.lessonId));
  const itemIds = new Set(kept.map((item) => item.id));
  const clips = library.clips.filter((clip) => itemIds.has(clip.itemId));
  // Restoring is strict about references, so leave no loose ends here.
  const owners = new Map(clips.map((clip) => [clip.id, clip.itemId]));
  const steps = new Map(kept.filter((item) => !item.stepId).map((item) => [item.id, item.lessonId]));
  const told = new Set(chosen.flatMap((lesson) => (lesson.passes ?? []).map((pass) => `${lesson.id}/${pass.id}`)));
  const items = kept.map((item) => {
    const row = { ...item, mainClipId: item.mainClipId && owners.get(item.mainClipId) === item.id ? item.mainClipId : null };
    if (!item.stepId || (steps.get(item.stepId) === item.lessonId && told.has(`${item.lessonId}/${item.passId}`))) return row;
    // Its step is gone. What was said is still worth keeping, as a card of its own.
    const { stepId: _step, passId: _pass, ...rest } = row;
    return rest;
  });
  const homes = new Map(items.map((item) => [item.id, item.lessonId]));
  const lessons = chosen.map((lesson) => ({ ...lesson, table: [...new Set(lesson.table)].filter((id) => homes.get(id) === lesson.id) }));

  const media: Backup['media'] = new Map();
  let bytes = 0;
  for (const ref of [...lessons.flatMap((lesson) => lesson.photos ?? []), ...items.map((item) => item.image), ...clips.map((clip) => clip.media)]) {
    if (ref?.kind !== 'blob') continue;
    const stored = await read('blobs', ref.id);
    if (!stored) throw new BackupError('A picture or recording is missing on this device, so the backup was not made.');
    bytes += stored.data.byteLength;
    if (bytes > most.bytes || media.size > most.files) throw new BackupError('This is too much for one backup file. Back up one lesson at a time instead.');
    media.set(stored.id, { id: stored.id, type: stored.type, sha256: await sha256(stored.data), data: new Uint8Array(stored.data) });
  }
  return { languages, lessons, items, clips, media };
}

/** A .glean file is an ordinary zip: library.json plus the original media. It says nothing about whose it is. */
export async function createBackup(library: Rows, lessonId?: string): Promise<Blob> {
  const { media: kept, ...rows } = await gather(library, lessonId, readOne, { bytes: LIMITS.total - 2 * LIMITS.library, files: LIMITS.files - 2 });
  const files: Record<string, Uint8Array> = {};
  const media = [...kept.values()].map(({ data, ...entry }) => {
    files[`media/${entry.id}`] = data;
    return entry;
  });
  const body = JSON.stringify({ format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), ...rows, media });
  files['library.json'] = strToU8(body);
  if (files['library.json'].length > LIMITS.library) throw new BackupError('This is too much for one backup file. Back up one lesson at a time instead.');

  // The same checks restoring runs. A backup that couldn't be opened again
  // should fail now, while the originals still exist.
  try {
    await check(JSON.parse(body) as Raw, files);
  } catch {
    throw new BackupError('Glean couldn’t make a backup it would be able to open again, so nothing was saved.');
  }
  const zip: Zippable = Object.fromEntries(Object.entries(files).map(([name, data]) => [name, [data, { level: name === 'library.json' ? 6 : 0 }]]));
  return new Blob([zipSync(zip) as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
}

// Reading. A backup can come from anywhere, so every field is checked and rebuilt.

function expand(bytes: Uint8Array): Record<string, Uint8Array> {
  const tooBig = () => new BackupError('This backup is too large to open safely on this device. Nothing was changed.');
  const most = Math.min(LIMITS.total, LIMITS.library + bytes.byteLength * LIMITS.ratio);
  const seen = new Set<string>();
  let total = 0;
  if (bytes.byteLength > LIMITS.total) throw tooBig();
  return unzipSync(bytes, {
    filter(entry) {
      if (entry.name !== 'library.json' && !entry.name.startsWith('media/')) return false;
      if (seen.has(entry.name)) throw bad('repeated file');
      seen.add(entry.name);
      const size = Math.max(entry.size, entry.originalSize);
      total += size;
      if (size > (entry.name === 'library.json' ? LIMITS.library : LIMITS.file) || total > most || seen.size > LIMITS.files) throw tooBig();
      return true;
    },
  });
}

type Raw = Record<string, unknown>;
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

async function check(body: Raw, files: Record<string, Uint8Array>): Promise<Backup> {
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

export async function readBackup(bytes: Uint8Array): Promise<Backup> {
  let files: Record<string, Uint8Array>;
  let body: Raw;
  try {
    files = expand(bytes);
    body = JSON.parse(strFromU8(files['library.json']!)) as Raw;
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError('That isn’t a Glean backup, or it is damaged. Choose a file ending in .glean.');
  }
  if (body?.format !== FORMAT) throw new BackupError('That isn’t a Glean backup, or it is damaged. Choose a file ending in .glean.');
  if (body.version !== 1 && body.version !== VERSION) throw new BackupError('This backup was made by a newer version of Glean. Update Glean, then try again.');
  return check(body, files);
}

// Restoring

export interface Restored {
  added: number;
  updated: number;
  /** Items kept beside an existing one because their pictures differ. */
  copied: number;
  /** What it did bring when that was no items at all: a language that has only been started, say. */
  besides?: { languages: number; lessons: number; recordings: number };
}

export const restoreBackup = async (library: Library, bytes: Uint8Array): Promise<Restored> => merge(library, await readBackup(bytes));

/**
 * Adds what is missing and takes the newer text of anything on both sides.
 * It never removes or replaces a picture or recording already on this device:
 * if the same id holds something different, the other version is added as a
 * separate copy. Copies get predictable ids, so doing it twice changes nothing.
 */
export async function merge(library: Library, backup: Backup, lasting = false): Promise<Restored> {
  const result: Restored = { added: 0, updated: 0, copied: 0 };

  const incoming = (ref: MediaRef | null) => (ref?.kind === 'blob' ? backup.media.get(ref.id)!.sha256 : (ref?.path ?? ''));
  const existing = async (ref: MediaRef | null) => {
    if (ref?.kind !== 'blob') return ref?.path ?? '';
    const stored = await readOne('blobs', ref.id);
    return stored ? sha256(stored.data) : '';
  };
  const suffix = async (value: string) => `-${(await sha256(new TextEncoder().encode(value))).slice(0, 12)}`;

  await library.write(async () => {
    const changes: Change[] = [];
    // A deleted item can still be in local trash. Reuse its exact picture
    // when restoring so the practice prompt keeps its identity. Never share
    // a live blob between owners, even when their pictures look identical.
    const live = new Set([...library.lessons.flatMap(l => l.photos ?? []),
      ...library.items.map(i => i.image), ...library.clips.map(c => c.media)]
      .flatMap(ref => ref?.kind === 'blob' ? [ref.id] : []));
    const keep = async (ref: MediaRef): Promise<MediaRef> => {
      if (ref.kind === 'asset') return ref;
      const { type, data } = backup.media.get(ref.id)!;
      const stored = await readOne('blobs', ref.id);
      if (stored && !live.has(ref.id) && stored.type === type && IMAGE_TYPE.test(type)
        && await sha256(stored.data) === incoming(ref)) return ref;
      const blobId = stored ? newId() : ref.id;
      // Another copy of a long recording is a lot to ask of a phone, so only where it's part of something larger.
      const whole = data.byteLength === data.buffer.byteLength ? data : data.slice();
      changes.push({ store: 'blobs', put: { id: blobId, type, data: whole.buffer as ArrayBuffer } });
      return { kind: 'blob', id: blobId };
    };
    const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((row) => [row.id, row]));
    const [languages, lessons, items, clips] = [byId(library.languages), byId(library.lessons), byId(library.items), byId(library.clips)];
    const newer = (theirs: { updatedAt: number }, mine?: { updatedAt: number }) => !mine || theirs.updatedAt > mine.updatedAt;
    const clipsFor = new Map<string, Clip[]>();
    for (const clip of backup.clips) clipsFor.set(clip.itemId, [...(clipsFor.get(clip.itemId) ?? []), clip]);

    for (const put of backup.languages) if (newer(put, languages.get(put.id))) changes.push({ store: 'languages', put });
    for (const lesson of backup.lessons) {
      const mine = lessons.get(lesson.id);
      const theirs = newer(lesson, mine);
      // Pictures of the setting and ways of telling add up. Neither side loses one.
      const known = new Set(await Promise.all((mine?.photos ?? []).map(existing)));
      const photos = [...(mine?.photos ?? [])];
      for (const photo of lesson.photos ?? []) if (!known.has(incoming(photo))) photos.push(await keep(photo));
      const passes = [...(mine?.passes ?? []), ...(lesson.passes ?? []).filter((pass) => !mine?.passes?.some((other) => other.id === pass.id))];
      if (!theirs && photos.length === (mine!.photos?.length ?? 0) && passes.length === (mine!.passes?.length ?? 0)) continue;
      changes.push({ store: 'lessons', put: { ...(theirs ? lesson : mine!), ...(photos.length ? { photos } : {}), ...(passes.length ? { passes } : {}) } });
    }

    for (const item of backup.items) {
      const mine = items.get(item.id);
      const picture = incoming(item.image);
      const minePicture = mine ? await existing(mine.image) : '';
      const clash = !!mine && (mine.lessonId !== item.lessonId || (!!minePicture && !!picture && minePicture !== picture));
      if (clash && !newer(item, mine) && mine.lessonId === item.lessonId) {
        // The picture was changed here since this backup. Keep what's here.
        await addClips(item, item.id);
        continue;
      }
      const itemId = clash ? item.id + (await suffix(picture + item.lessonId)) : item.id;
      const current = items.get(itemId);
      const clipIds = await addClips(item, itemId, clash);
      // A practice attempt doesn't change the edit time. Join the two histories
      // even when the lesson text on this device is the newer version.
      const recall = mergeAttempts(current?.recall, item.recall);
      if (current && !newer(item, current)) {
        if (recall && recall !== current.recall) {
          changes.push({ store: 'items', put: { ...current, recall } });
          result.updated++;
        }
        continue;
      }
      const image = minePicture && !clash ? mine!.image : current?.image ?? (item.image && (await keep(item.image)));
      changes.push({ store: 'items', put: { ...item, id: itemId, image, mainClipId: item.mainClipId && clipIds.get(item.mainClipId)!, ...(recall && { recall }) } });
      result[clash ? 'copied' : current ? 'updated' : 'added']++;
    }

    /** Returns where each of the item's recordings ended up. */
    async function addClips(item: Item, itemId: string, copy = false): Promise<Map<string, string>> {
      const placed = new Map<string, string>();
      for (const clip of clipsFor.get(item.id) ?? []) {
        const sound = incoming(clip.media);
        const mine = clips.get(clip.id);
        const same = !!mine && mine.itemId === itemId && (await existing(mine.media)) === sound;
        const clipId = !copy && (!mine || same) ? clip.id : clip.id + (await suffix(sound + itemId));
        placed.set(clip.id, clipId);
        if (clips.has(clipId)) continue;
        changes.push({ store: 'clips', put: { ...clip, id: clipId, itemId, media: await keep(clip.media) } });
      }
      return placed;
    }
    const count = (store: Change['store']) => changes.filter((change) => change.store === store).length;
    if (changes.length && !result.added && !result.updated && !result.copied) result.besides = { languages: count('languages'), lessons: count('lessons'), recordings: count('clips') };
    return changes;
  }, lasting);
  return result;
}
