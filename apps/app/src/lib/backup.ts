import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { readOne, type Change } from './db';
import { IMAGE_TYPE } from './files';
import { newId, type Library } from './library.svelte';
import { bad, BackupError, checkBackup, LIMITS, sha256, type Backup, type Raw, type Rows } from './library-format';
import { mergeAttempts } from './recall-history';
import type { Clip, Item, MediaRef } from './types';

export { BackupError, checkRows, LIMITS, sha256, type Backup } from './library-format';

const FORMAT = 'glean-backup';
/** 2 adds routines told several ways, story transcripts and checked writing. Version 1 files open as they always did. */
const VERSION = 2;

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
    await checkBackup(JSON.parse(body) as Raw, files);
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
  return checkBackup(body, files);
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
