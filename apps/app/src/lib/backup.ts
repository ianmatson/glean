import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { readOne, type Change } from './db';
import { IMAGE_TYPE, LARGEST_FILE, SOUND_TYPE } from './files';
import { newId, type Library } from './library.svelte';
import { SAMPLE_ASSET } from './sample';
import { LEVELS, type Clip, type Item, type Language, type Lesson, type MediaRef } from './types';

const FORMAT = 'glean-backup';
const VERSION = 1;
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

/** A .glean file is an ordinary zip: library.json plus the original media. */
export async function createBackup(library: Pick<Library, keyof Rows>, lessonId?: string): Promise<Blob> {
  const chosen = library.lessons.filter((lesson) => !lessonId || lesson.id === lessonId);
  const lessonIds = new Set(chosen.map((lesson) => lesson.id));
  const languageIds = new Set(chosen.map((lesson) => lesson.languageId));
  const languages = library.languages.filter((language) => languageIds.has(language.id));
  const kept = library.items.filter((item) => lessonIds.has(item.lessonId));
  const itemIds = new Set(kept.map((item) => item.id));
  const clips = library.clips.filter((clip) => itemIds.has(clip.itemId));
  // Restoring is strict about references, so leave no loose ends here.
  const owners = new Map(clips.map((clip) => [clip.id, clip.itemId]));
  const items = kept.map((item) => ({ ...item, mainClipId: item.mainClipId && owners.get(item.mainClipId) === item.id ? item.mainClipId : null }));
  const homes = new Map(items.map((item) => [item.id, item.lessonId]));
  const lessons = chosen.map((lesson) => ({ ...lesson, table: [...new Set(lesson.table)].filter((id) => homes.get(id) === lesson.id) }));

  const files: Record<string, Uint8Array> = {};
  const media: Omit<Media, 'data'>[] = [];
  let total = 0;
  for (const ref of [...items.map((item) => item.image), ...clips.map((clip) => clip.media)]) {
    if (ref?.kind !== 'blob') continue;
    const stored = await readOne('blobs', ref.id);
    if (!stored) throw new BackupError('A picture or recording is missing on this device, so the backup was not made.');
    total += stored.data.byteLength;
    if (total > LIMITS.total - 2 * LIMITS.library || media.length > LIMITS.files - 2) throw new BackupError('This is too much for one backup file. Back up one lesson at a time instead.');
    media.push({ id: stored.id, type: stored.type, sha256: await sha256(stored.data) });
    files[`media/${stored.id}`] = new Uint8Array(stored.data);
  }
  const body = JSON.stringify({ format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), languages, lessons, items, clips, media });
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

async function check(body: Raw, files: Record<string, Uint8Array>): Promise<Backup> {
  const media = new Map<string, Media>();
  for (const row of rows(body, 'media')) {
    const entry = { id: id(row, 'id'), type: text(row, 'type', 100), sha256: text(row, 'sha256', 64), data: files[`media/${id(row, 'id')}`]! };
    if (!entry.data || entry.data.length > LIMITS.file || !(IMAGE_TYPE.test(entry.type) || SOUND_TYPE.test(entry.type))) throw bad('media');
    if ((await sha256(entry.data as Uint8Array<ArrayBuffer>)) !== entry.sha256) throw bad('a picture or recording has changed');
    media.set(entry.id, entry);
  }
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
    return { ...base(row), languageId: row.languageId as string, title: text(row, 'title'), level, table: row.table as string[], sample: row.sample === true };
  });
  const lessonIds = new Set(lessons.map((lesson) => lesson.id));
  const items = rows(body, 'items').map((row): Item => {
    if (!lessonIds.has(id(row, 'lessonId'))) throw bad('items');
    return {
      ...base(row), lessonId: row.lessonId as string, order: count(row, 'order'),
      cue: text(row, 'cue'), expression: text(row, 'expression'), note: text(row, 'note'),
      image: row.image === null ? null : refer(row.image, IMAGE_TYPE),
      flagged: row.flagged === true, mainClipId: row.mainClipId === null ? null : id(row, 'mainClipId'),
      right: count(row, 'right'), missed: count(row, 'missed'),
    };
  });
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
  return { languages, lessons, items, clips, media };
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
  if (body.version !== VERSION) throw new BackupError('This backup was made by a newer version of Glean. Update Glean, then try again.');
  return check(body, files);
}

// Restoring

export interface Restored {
  added: number;
  updated: number;
  /** Items kept beside an existing one because their pictures differ. */
  copied: number;
}

/**
 * Adds what is missing and takes the newer text of anything on both sides.
 * It never removes or replaces a picture or recording already on this device:
 * if the same id holds something different, the backup's version is added as a
 * separate copy. Copies get predictable ids, so restoring twice changes nothing.
 */
export async function restoreBackup(library: Library, bytes: Uint8Array): Promise<Restored> {
  const backup = await readBackup(bytes);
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
    /** Stores a file under an id nothing on this device uses. */
    const keep = async (ref: MediaRef): Promise<MediaRef> => {
      if (ref.kind === 'asset') return ref;
      const { type, data } = backup.media.get(ref.id)!;
      const blobId = (await readOne('blobs', ref.id)) ? newId() : ref.id;
      changes.push({ store: 'blobs', put: { id: blobId, type, data: data.slice().buffer as ArrayBuffer } });
      return { kind: 'blob', id: blobId };
    };
    const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((row) => [row.id, row]));
    const [languages, lessons, items, clips] = [byId(library.languages), byId(library.lessons), byId(library.items), byId(library.clips)];
    const newer = (theirs: { updatedAt: number }, mine?: { updatedAt: number }) => !mine || theirs.updatedAt > mine.updatedAt;

    for (const put of backup.languages) if (newer(put, languages.get(put.id))) changes.push({ store: 'languages', put });
    for (const put of backup.lessons) if (newer(put, lessons.get(put.id))) changes.push({ store: 'lessons', put });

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
      if (!newer(item, current)) continue;
      const image = minePicture && !clash ? mine!.image : current?.image ?? (item.image && (await keep(item.image)));
      changes.push({ store: 'items', put: { ...item, id: itemId, image, mainClipId: item.mainClipId && clipIds.get(item.mainClipId)! } });
      result[clash ? 'copied' : current ? 'updated' : 'added']++;
    }

    /** Returns where each of the item's recordings ended up. */
    async function addClips(item: Item, itemId: string, copy = false): Promise<Map<string, string>> {
      const placed = new Map<string, string>();
      for (const clip of backup.clips.filter((candidate) => candidate.itemId === item.id)) {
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
    return changes;
  });
  return result;
}
