import { checkRows, LIMITS, sha256 } from './backup';
import { Changed, type Change, type Store } from './db';
import { IMAGE_TYPE, SOUND_TYPE } from './files';
import type { Rows } from './sync-merge';
import { BLOCK, Cloud, SyncError, transfer, validHash } from './sync-wire';
import type { StoredBlob } from './types';

interface FileInfo {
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

export type Progress = (done: number, total: number) => void;
export const meta = (id: string, value: string | number | boolean): Change => ({ store: 'meta', put: { id, value } });
const fingerprint = (file: FileInfo) => meta('fingerprint:' + file.id, JSON.stringify(file));
const sameFile = (a: FileInfo, b: FileInfo) => a.type === b.type && a.size === b.size && a.hashes.join() === b.hashes.join();
const part = (data: ArrayBuffer, i: number) => data.byteLength <= BLOCK ? data : data.slice(i * BLOCK, (i + 1) * BLOCK);
const byId = (files: FileInfo[]) => new Map(files.map(file => [file.id, file]));
const mediaIds = (rows: Rows) => [
  ...rows.lessons.flatMap(lesson => lesson.photos ?? []), ...rows.items.map(item => item.image), ...rows.clips.map(clip => clip.media),
].flatMap(ref => ref?.kind === 'blob' ? [ref.id] : []).sort();

async function describe({ id, type, data }: StoredBlob): Promise<FileInfo> {
  const hashes: string[] = [];
  for (let i = 0; i * BLOCK < data.byteLength; i++) hashes.push(await sha256(part(data, i)));
  return { id, type, size: data.byteLength, hashes };
}

/** Read only finished, referenced media. Cached digests are invalidated by the
 * same IndexedDB transaction that replaces or removes a file. */
export async function localManifest(store: Store, version: string, signal: AbortSignal): Promise<Manifest> {
  const rows = await store.rows();
  const cached = byId((await store.metadata('fingerprint:')).map(row => JSON.parse(String(row.value)) as FileInfo));
  const files: FileInfo[] = [];
  const changes: Change[] = [];
  for (const id of mediaIds(rows)) {
    signal.throwIfAborted();
    let file = cached.get(id);
    if (!file) {
      const blob = await store.one('blobs', id);
      if (!blob) throw new Error('Missing file');
      file = await describe(blob);
      changes.push(fingerprint(file));
    }
    files.push(file);
  }
  await store.commit(changes, false, version);
  return checked({ version: 1, rows, files });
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
  if (size > 5 * 1024 ** 3 || files.reduce((sum, file) => sum + file.hashes.length, 0) > 24_000) throw new SyncError(413);
  const media = byId(files);
  if (media.size !== files.length) throw new Error('Repeated file');
  return { version: 1, rows: checkRows(input.rows, media), files };
}

async function unpack(stream: ReadableStream<Uint8Array>) {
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
  return checked(JSON.parse(text + decoder.decode()) as Manifest);
}

export async function downloadManifest(cloud: Cloud, parts: string[]) {
  const bytes: ArrayBuffer[] = [];
  for (const hash of parts) bytes.push(await cloud.download(hash));
  return unpack(new Blob(bytes).stream().pipeThrough(new DecompressionStream('gzip')));
}

/** A restored archive can use the same local file ID for different bytes.
 * Give the remote file its own key before merging those references. This
 * preserves the two versions and never replaces a file on the device. */
export function separateFiles(local: Manifest, remote: Manifest) {
  const here = byId(local.files);
  const rename = new Map<string, string>();
  for (const file of remote.files) {
    const other = here.get(file.id);
    if (other && !sameFile(file, other)) rename.set(file.id, crypto.randomUUID());
  }
  if (!rename.size) return remote;
  const next = structuredClone(remote);
  const { lessons, items, clips } = next.rows;
  for (const ref of [...lessons.flatMap(l => l.photos ?? []), ...items.map(i => i.image), ...clips.map(c => c.media)]) {
    if (ref?.kind === 'blob') ref.id = rename.get(ref.id) ?? ref.id;
  }
  for (const file of next.files) file.id = rename.get(file.id) ?? file.id;
  return next;
}

/** Retry a long download at block boundaries. Unfinished bytes have IDs
 * outside the range of valid file names and are never part of a library. */
async function receive(store: Store, cloud: Cloud, file: FileInfo) {
  if (file.hashes.length === 1) return cloud.download(file.hashes[0]!);
  const data = new Uint8Array(file.size);
  for (const [i, hash] of file.hashes.entries()) {
    const id = 'part:' + hash;
    let bytes = (await store.one('blobs', id))?.data;
    if (!bytes || await sha256(bytes) !== hash) {
      bytes = await cloud.download(hash);
      await store.commit([{ store: 'blobs', put: { id, type: '', data: bytes } }]);
    }
    if (bytes.byteLength !== Math.min(BLOCK, file.size - i * BLOCK)) throw new Error('Wrong block size');
    data.set(new Uint8Array(bytes), i * BLOCK);
  }
  return data.buffer;
}

/** Stage new files before switching the local revision. A matching file in
 * the trash can be reclaimed, but a different one must never be overwritten. */
export async function materialize(store: Store, cloud: Cloud, local: Manifest, remote: Manifest, rows: Rows,
  copies: Map<string, string>, progress: Progress, version: string) {
  const here = byId(local.files);
  const there = byId(remote.files);
  const files = mediaIds(rows).map(id => {
    const source = copies.get(id) ?? id;
    const a = here.get(source);
    const b = there.get(source);
    if (a && b && !sameFile(a, b)) throw new Error('File identity collision');
    const file = b ?? a;
    if (!file) throw new Error('Missing file');
    return { ...file, id };
  });
  const merged = checked({ version: 1, rows, files });
  const needed = files.filter(file => !here.has(file.id));
  // A previous pull may have been interrupted by another local edit. In
  // particular, a new attempt may assign different conflict-copy IDs.
  const live = new Set(files.map(file => file.id));
  const stale: Change[] = [];
  for (const key of await store.keys('meta', 'incoming:')) {
    const id = key.slice('incoming:'.length);
    if (live.has(id) || here.has(id)) continue;
    stale.push({ store: 'blobs', remove: id }, { store: 'meta', remove: key });
  }
  const parts = new Set(needed.flatMap(file => file.hashes.map(hash => 'part:' + hash)));
  for (const id of await store.keys('blobs', 'part:')) if (!parts.has(id)) stale.push({ store: 'blobs', remove: id });
  if (stale.length) {
    await store.commit(stale, false, version);
    if (await store.version() !== version) throw new Changed();
  }
  await transfer(needed, async file => {
    cloud.signal.throwIfAborted();
    const blob = await store.one('blobs', file.id);
    if (blob) {
      if (!sameFile(await describe(blob), file)) throw new Error('Conflicting local file');
      return;
    }
    const source = copies.get(file.id);
    const stored = source && here.has(source) ? await store.one('blobs', source) : null;
    const data = stored ? stored.data : await receive(store, cloud, file);
    if (data.byteLength !== file.size) throw new Error('Wrong file size');
    await store.stage({ id: file.id, type: file.type, data }, file.hashes.length > 1 ? file.hashes : []);
  }, progress, file => file.size > BLOCK);

  const changes: Change[] = needed.map(fingerprint);
  const remove = new Set(local.files.filter(file => !live.has(file.id)).map(file => file.id));
  for (const key of await store.keys('meta', 'incoming:')) {
    const id = key.slice('incoming:'.length);
    if (!live.has(id)) remove.add(id);
    changes.push({ store: 'meta', remove: key });
  }
  for (const id of remove) changes.push({ store: 'blobs', remove: id });
  for (const id of await store.keys('blobs', 'part:')) changes.push({ store: 'blobs', remove: id });
  return { merged, changes };
}

export async function sendManifest(store: Store, cloud: Cloud, manifest: Manifest, remote: Manifest, progress: Progress) {
  const body = new Blob([JSON.stringify(manifest)]);
  if (body.size > LIMITS.library) throw new SyncError(413);
  const compressed = await new Response(body.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  if (compressed.byteLength > BLOCK * 8) throw new SyncError(413);
  const parts = (await describe({ data: compressed, type: '', id: '' })).hashes;
  const media = [...new Set(manifest.files.flatMap(file => file.hashes))];
  const known = new Set(remote.files.flatMap(file => file.hashes));
  const missing = await cloud.missing([...parts, ...media.filter(hash => !known.has(hash))]);
  const jobs: { large: boolean; upload: () => Promise<void> }[] = [];
  const add = (hashes: string[], read: () => Promise<ArrayBuffer | undefined>) => {
    const indices = hashes.flatMap((hash, index) => missing.delete(hash) ? [index] : []);
    if (indices.length) jobs.push({ large: hashes.length > 1, upload: async () => {
      const bytes = await read();
      if (!bytes) throw new Changed();
      for (const i of indices) await cloud.upload(hashes[i]!, part(bytes, i));
    } });
  };
  add(parts, async () => compressed);
  for (const file of manifest.files) add(file.hashes, async () => (await store.one('blobs', file.id))?.data);
  await transfer(jobs, job => job.upload(), progress, job => job.large);
  return { parts, media };
}
