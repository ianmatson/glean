import { BlobReader, Uint8ArrayWriter, ZipReader } from '@zip.js/zip.js/lib/zip-core-custom.js';
import { LIMITS } from './library-format.ts';

export type ImmerseEntry = {
  path: string;
  size: number;
  crc: number;
  read: (signal?: AbortSignal) => Promise<Uint8Array<ArrayBuffer>>;
};

const MAX_BYTES = 10 * 1024 ** 3;
const MAX_ENTRIES = 48_000;
const invalid = () => new DOMException('Invalid Immerse archive', 'DataError');

// zip.js streams the bodies but reads the central directory in one operation.
// Bound the range *before* allocating it, including on malformed ZIP64 input.
class ExportReader extends BlobReader {
  override readUint8Array(offset: number, length: number) {
    if (length > LIMITS.library || offset < 0 || length < 0) throw invalid();
    return super.readUint8Array(offset, length);
  }
}

/** Index the ZIP by entry, never by name. Immerse can repeat a picture path. */
export async function immerseEntries(file: Blob, signal?: AbortSignal): Promise<ImmerseEntry[]> {
  signal?.throwIfAborted();
  if (file.size > MAX_BYTES) throw invalid();
  const zip = new ZipReader(new ExportReader(file), {
    useWebWorkers: false,
    filenameValidation: 'strict',
    checkLocalFilename: true,
    checkOverlappingEntry: true,
    checkCrc32: true,
  });
  const entries: ImmerseEntry[] = [];
  const offsets = new Set<number>();
  let total = 0;
  for await (const entry of zip.getEntriesGenerator({ signal })) {
    const { filename: path, uncompressedSize: size, compressedSize, compressionMethod, offset, crc32: crc } = entry;
    if (offsets.has(offset) || offsets.size >= MAX_ENTRIES || entry.encrypted || entry.symlink ||
        path.length > 4096 || path.includes('\\') || (compressionMethod !== 0 && compressionMethod !== 8) ||
        size > LIMITS.file || (total += size) > MAX_BYTES || crc === undefined ||
        offset + compressedSize > file.size || (compressionMethod === 0 && compressedSize !== size)) throw invalid();
    offsets.add(offset);
    if (entry.directory) continue;
    entries.push({
      path, size, crc,
      // The native stream checks the actual output size and CRC as it inflates.
      read: async (signal) => {
        signal?.throwIfAborted();
        const bytes = await entry.getData(new Uint8ArrayWriter(), { signal });
        // WebKit can retain completed ZIP writers. Transfer the bytes to
        // the caller so a retained writer holds only a detached buffer.
        return structuredClone(bytes, { transfer: [bytes.buffer] });
      },
    });
  }
  return entries;
}
