import { LIMIT_HEADER, USED_HEADER, usage, type CloudUsage } from './cloud-usage';
import { BLOCK, sha256, SyncError, validHash } from './library-format';
export { BLOCK, SyncError, validHash } from './library-format';

export interface Head {
  revision: number;
  parts: string[];
  receipt: string | null;
  storage: CloudUsage | null;
}

// An older Worker may not send these. Bad or absent telemetry must not
// prevent a recording from reaching the library, or show a false zero.
function storage({ headers }: Response) {
  const used = headers.get(USED_HEADER);
  const limit = headers.get(LIMIT_HEADER);
  if (!used || !limit || !/^\d+$/.test(used) || !/^\d+$/.test(limit)) return null;
  return usage(Number(used), Number(limit));
}

export interface Publication {
  revision: number;
  write: string;
  parts: string[];
  media: string[];
}

/** Never follow a redirect with lesson data. A cookie alone isn't enough:
 * the account whose local storage we opened must still own that cookie. */
export class Cloud {
  constructor(readonly account: string, readonly device: string, readonly signal: AbortSignal) {}

  async #request(path: string, payload?: object) {
    this.signal.throwIfAborted();
    const binary = payload instanceof ArrayBuffer;
    const headers: Record<string, string> = { 'X-Glean-Account': this.account, 'X-Glean-Device': this.device };
    if (payload) headers['Content-Type'] = binary ? 'application/octet-stream' : 'application/json';
    const response = await fetch('/api/sync/' + path, {
      method: binary ? 'PUT' : payload ? 'POST' : 'GET',
      body: binary ? payload : JSON.stringify(payload),
      // Default fetch mode preserves Origin on WebKit POST/PUT under
      // no-referrer. The API rejects null origins, just as sign-in does.
      credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      signal: AbortSignal.any([this.signal, AbortSignal.timeout(120_000)]),
      headers,
    });
    if (!response.ok) throw new SyncError(response.status);
    return response;
  }

  async head(): Promise<Head> {
    const response = await this.#request('head');
    const head = await response.json() as Head;
    if (!Number.isSafeInteger(head.revision) || head.revision < 0 || !Array.isArray(head.parts)
      || head.parts.length > 8 || !head.parts.every(validHash) || !!head.parts.length !== !!head.revision
      || (head.receipt !== null && typeof head.receipt !== 'string')) throw new Error('Invalid revision');
    return { ...head, storage: storage(response) };
  }

  async missing(hashes: string[]) {
    const missing = new Set<string>();
    for (let i = 0; i < hashes.length; i += 512) {
      const batch = hashes.slice(i, i + 512);
      const data = await (await this.#request('missing', { hashes: batch })).json() as { missing: string[] };
      if (!Array.isArray(data.missing) || !data.missing.every(hash => batch.includes(hash))) throw new Error('Unknown blocks');
      for (const hash of data.missing) missing.add(hash);
    }
    return missing;
  }

  async download(hash: string) {
    if (!validHash(hash)) throw new Error('Invalid block');
    const data = await (await this.#request('blocks/' + hash)).arrayBuffer();
    if (!data.byteLength || data.byteLength > BLOCK || await sha256(data) !== hash) throw new Error('Damaged block');
    return data;
  }

  async upload(hash: string, data: ArrayBuffer) {
    await this.#request('blocks/' + hash, data);
  }

  async publish(write: Publication) {
    const response = await this.#request('commit', write);
    const result = await response.json() as { revision: number };
    if (result.revision !== write.revision + 1) throw new Error('Unconfirmed revision');
    return storage(response);
  }
}

/** Fetch small clips in parallel, but let only one task hold a long
 * recording in memory at a time. Wait for outstanding tasks before retry. */
export async function transfer<T>(entries: T[], run: (entry: T) => Promise<void>, progress: (done: number, total: number) => void,
  large: (entry: T) => boolean) {
  const small: T[] = [];
  const big: T[] = [];
  for (const entry of entries) (large(entry) ? big : small).push(entry);
  let next = 0;
  let done = 0;
  let failed = false;
  if (entries.length) progress(0, entries.length);
  const worker = async (lane: number) => {
    while (!failed && ((lane === 0 && big.length) || next < small.length)) {
      try {
        await run(lane === 0 && big.length ? big.pop()! : small[next++]!);
        progress(++done, entries.length);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  const settled = await Promise.allSettled([worker(0), worker(1), worker(2)]);
  for (const result of settled) if (result.status === 'rejected') throw result.reason;
}
