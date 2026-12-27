import { bad, BackupError, checkRows, IMAGE_TYPE, LIMITS, sha256, SOUND_TYPE, validHash, type Raw, type Rows } from './library-format';

/**
 * Large .glean files. No ZIP32 offsets, compressed lengths or whole-file reads.
 * A fixed ASCII header precedes a UTF-8 index and the original media in index
 * order. Each length is relative to the previous end, so no two files can
 * overlap. Only the index and one media file need to be in JS memory.
 */
const MAGIC = 'GLEAN3\n';
const HEADER = MAGIC.length + 8 + 64; // hex index length, hex SHA-256 of the index
// Leave room to rescue a library that already exceeds the sync allowance.
const MAX_INDEX = 2 * LIMITS.library;
const MAX_BYTES = 10 * 1024 ** 3;
const MAX_FILES = 48_000;
const tooBig = () => new BackupError('This is too much for one backup file. Back up one lesson at a time instead.');

export interface Entry {
  id: string;
  type: string;
  size: number;
  sha256: string;
}

export interface Archive extends Rows {
  media: Map<string, Entry>;
  read: (entry: Entry) => Promise<Uint8Array<ArrayBuffer>>;
}

export function checkSize(count: number, size: number) {
  if (count > MAX_FILES || size > MAX_BYTES) throw tooBig();
}

function index(body: Raw, length: number) {
  if (body?.format !== 'glean-backup' || body.version !== 3 || !Array.isArray(body.media)) throw bad('index');
  if (body.media.length > MAX_FILES || length > MAX_BYTES) throw bad('archive length');
  const media = new Map<string, Entry>();
  let size = 0;
  for (const file of body.media) {
    if (!file || typeof file.id !== 'string' || !/^[\w-]{1,200}$/.test(file.id) || file.id.startsWith('draft-')
      || media.has(file.id) || typeof file.type !== 'string' || file.type.length > 100
      || !(IMAGE_TYPE.test(file.type) || SOUND_TYPE.test(file.type)) || !validHash(file.sha256)
      || !Number.isSafeInteger(file.size) || file.size <= 0 || file.size > LIMITS.file) throw bad('media');
    size += file.size;
    media.set(file.id, { id: file.id, type: file.type, size: file.size, sha256: file.sha256 });
  }
  if (length !== size) throw bad('media length');
  return { ...checkRows(body, media), media };
}

/** The browser can back each immutable Blob part with disk independently. */
export async function packLarge(rows: Rows, media: Entry[], parts: Blob[]): Promise<Blob> {
  const data = new TextEncoder().encode(JSON.stringify({ format: 'glean-backup', version: 3, exportedAt: new Date().toISOString(), ...rows, media }));
  if (data.byteLength > MAX_INDEX) throw tooBig();
  try {
    if (parts.length !== media.length || parts.some((file, i) => file.size !== media[i]!.size)) throw bad('media');
    index(JSON.parse(new TextDecoder().decode(data)), parts.reduce((sum, file) => sum + file.size, 0));
  } catch {
    throw new BackupError('Glean couldn’t make a backup it would be able to open again, so nothing was saved.');
  }
  const header = MAGIC + data.byteLength.toString(16).padStart(8, '0') + await sha256(data);
  return new Blob([header, data, ...parts], { type: 'application/octet-stream' });
}

export async function openLarge(input: Blob | Uint8Array): Promise<Archive | null> {
  const length = input instanceof Blob ? input.size : input.byteLength;
  const range = async (from: number, to: number) => input instanceof Blob
    ? new Uint8Array(await input.slice(from, to).arrayBuffer())
    : input.subarray(from, to) as Uint8Array<ArrayBuffer>;

  const header = String.fromCharCode(...await range(0, HEADER));
  if (!header.startsWith(MAGIC)) return null;
  if (!/^[0-9a-f]{72}$/.test(header.slice(MAGIC.length))) throw bad('header');
  const size = Number.parseInt(header.slice(MAGIC.length, MAGIC.length + 8), 16);
  if (!size || size > MAX_INDEX || HEADER + size > length) throw bad('index length');
  const bytes = await range(HEADER, HEADER + size);
  if (await sha256(bytes) !== header.slice(-64)) throw bad('index checksum');
  let body: Raw;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw bad('index');
  }
  const rows = index(body, length - HEADER - size);
  const offsets = new Map<string, number>();
  let at = HEADER + size;
  for (const file of rows.media.values()) {
    offsets.set(file.id, at);
    at += file.size;
  }
  return {
    ...rows,
    async read(entry) {
      const start = offsets.get(entry.id)!;
      const data = await range(start, start + entry.size);
      if (data.byteLength !== entry.size || await sha256(data) !== entry.sha256) throw bad('a picture or recording has changed');
      return data;
    },
  };
}
