import { importContext, reportInterrupted, type ImportContext, type ImportMetrics } from '../../../../packages/telemetry/browser';
import { current, FIRST, IMPORT_FILE, libraryOf, withMediaLock, type Change } from './db';
import { read as readDevice } from './device';
import type { Destination } from './draft';
import { references } from './library-format';

const JOB = 'immerse-job';
const RUN = 'immerse-run';
const LAST = 'immerse-last';
const REPORT = 'immerse-report:';
export const marker = (id: string) => IMPORT_FILE + id;
const unavailable = () => new DOMException('Import changed', 'InvalidStateError');

export type ImportSpec = {
  archive: string; destination: Destination; selected: string[]; total: number;
};
type Job = ImportSpec & { id: string; languageId: string };
export type PendingImport = Job & { done: number; bytes: number };
type Diagnostic = { context: ImportContext; metrics: ImportMetrics };

async function job(): Promise<Job | undefined> {
  const row = await current().one('meta', JOB);
  if (row) return JSON.parse(String(row.value));
}

async function staged() {
  const rows = await current().metadata(IMPORT_FILE);
  return new Map(rows.map(row => [row.id.slice(IMPORT_FILE.length), Number(row.value)]));
}

export async function pendingImport(): Promise<PendingImport | null> {
  const pending = await job();
  if (!pending) return null;
  const files = await staged();
  if ((await job())?.id !== pending.id) return null;
  return { ...pending, done: files.size, bytes: [...files.values()].reduce((sum, size) => sum + size, 0) };
}

export async function owner(accountId?: string) {
  const { account, first, turn } = await readDevice();
  if (!account || (accountId && account !== accountId) || current().name !== (first === account ? FIRST : libraryOf(account))) {
    throw unavailable();
  }
  return turn;
}

// Never infer ownership from a blob name alone. A marker is written in the
// same transaction as its bytes. Check every kind of live reference, then
// condition the deletion on the library still being at that revision.
async function reclaim(keys: string[], changes: Change[] = []) {
  if (!keys.length && !changes.length) return;
  const store = current();
  const { rows, version } = await store.snapshot();
  const live = new Set(references(rows));
  for (const key of keys) {
    const id = key.slice(key.indexOf(':') + 1);
    if (!live.has(id)) changes.push({ store: 'blobs', remove: id });
    changes.push({ store: 'meta', remove: key });
  }
  await store.commit(changes, true, version);
}

function finished(id: string, run?: string): Change[] {
  return [
    { store: 'meta', remove: JOB },
    { store: 'meta', remove: RUN, expect: run ?? id },
    { store: 'meta', remove: LAST },
  ];
}

async function remove(id: string, run?: string) {
  await reclaim(await current().keys('meta', IMPORT_FILE), finished(id, run));
}

export function discardImport(id: string, signal?: AbortSignal) {
  // Allow a brief startup sync to finish. Never leave a delete queued
  // indefinitely or let it run after the user has closed the screen.
  const timeout = AbortSignal.timeout(1500);
  const waiting = signal ? AbortSignal.any([signal, timeout]) : timeout;
  return withMediaLock(async () => {
    waiting.throwIfAborted();
    await owner();
    if ((await job())?.id !== id) throw unavailable();
    try {
      await interrupted();
    } catch (error) {
      // An out-of-space device still needs the delete-only path.
      if (!(error instanceof DOMException && error.name === 'QuotaExceededError')) throw error;
      const run = (await current().one('meta', RUN))?.value;
      if (typeof run !== 'string' || (await job())?.id !== id) throw unavailable();
      signal?.throwIfAborted();
      await remove(id, run);
      forget(run);
      return;
    }
    signal?.throwIfAborted();
    await remove(id);
    retryReports();
  }, waiting);
}

// The small synchronous breadcrumb can survive the death of the process
// *inside* read/decode/write. IndexedDB also checkpoints each completed file.
const crumb = (run: string) => 'glean-import:' + run;
function forget(run: string) {
  try { localStorage.removeItem(crumb(run)); } catch { /* restricted storage */ }
}

async function interrupted() {
  const store = current();
  const pending = await job();
  if (!pending) return;
  const run = (await store.one('meta', RUN))?.value;
  // The job ID itself is the parked state. An active attempt owns a fresh nonce.
  if (typeof run !== 'string' || run === pending.id) return;
  const changes: Change[] = [
    { store: 'meta', put: { id: RUN, value: pending.id }, expect: run },
    { store: 'meta', remove: LAST },
  ];
  const saved = await store.one('meta', LAST);
  if (saved) {
    const data: Diagnostic = JSON.parse(String(saved.value));
    try {
      const latest = JSON.parse(localStorage.getItem(crumb(run)) || 'null') as ImportMetrics | null;
      if (latest && latest.completed_files >= data.metrics.completed_files) data.metrics = latest;
    } catch { /* Use the last durable measurement. */ }
    changes.push({ store: 'meta', put: { id: REPORT + run, value: JSON.stringify(data) } });
  }
  await store.commit(changes, true);
  if (saved) forget(run);
}

async function deliver() {
  const store = current();
  for (const row of await store.metadata(REPORT)) {
    const { context, metrics } = JSON.parse(String(row.value)) as Diagnostic;
    if (!await reportInterrupted(context, metrics)) break;
    await store.commit([{ store: 'meta', remove: row.id }]);
  }
}

function retryReports() {
  const locks = globalThis.navigator?.locks;
  const sending = locks ? locks.request(current().name + '-import-reports', deliver) : deliver();
  void sending.catch(() => {}); // A later launch or reconnect can retry.
}

// Old imports and interrupted pulls can both leave unpublished files in
// the deterministic Immerse slots. Run under sync's lock before taking a
// library version, including when a pull stopped since this tab opened.
async function clearIncoming() {
  if (!globalThis.navigator?.locks) return;
  const keys = (await current().keys('meta', 'incoming:imm-'))
    .filter(key => /^incoming:imm-(?:[a-f0-9]{32}-){3}(?:image|sound-\d{1,6})$/.test(key));
  await reclaim(keys);
}

/** Called after opening the signed-in library, even if the user never
 * visits Import. Waiting for another tab must not hold up startup or sync. */
export function recoverImports() {
  globalThis.addEventListener?.('online', retryReports);
  void withMediaLock(async () => {
    await owner();
    // Without a cross-tab lock, opening a second tab cannot distinguish
    // a dead process from a live import. Wait for explicit resume/discard.
    if (!globalThis.navigator?.locks) return;
    await interrupted();
    await clearIncoming();
  }).then(retryReports, retryReports);
}

/** Must be called under the account's media lock. Bind the original
 * archive, language and lesson selection to an isolated set of file IDs. */
export async function startImport(spec: ImportSpec, languageId: string, metrics: ImportMetrics, resume?: string) {
  const store = current();
  const previous = await job();
  if (previous?.id !== resume || (previous && (previous.archive !== spec.archive || previous.languageId !== languageId
    || previous.selected.join() !== spec.selected.join()))) throw unavailable();
  if (previous) {
    await interrupted();
    retryReports();
  }
  await clearIncoming();
  const id = resume ?? crypto.randomUUID();
  const run = crypto.randomUUID();
  const lock = { id: RUN, value: run };
  const context = importContext();
  const checkpoint = (sample = metrics) => context ? { id: LAST, value: JSON.stringify({ context, metrics: sample }) } : undefined;
  const state = checkpoint();
  await store.commit([
    { store: 'meta', put: lock, expect: resume },
    { store: 'meta', put: { id: JOB, value: JSON.stringify(previous ?? { ...spec, languageId, id }) } },
    ...(state ? [{ store: 'meta' as const, put: state }] : []),
  ], true);
  return {
    readFiles: staged,
    note() {
      if (!context) return;
      try { localStorage.setItem(crumb(run), JSON.stringify(metrics)); } catch { /* IndexedDB still checkpoints. */ }
    },
    stage: (file: string, completed_files: number, bytes: number) => ({
      owner: lock, marker: marker(file),
      checkpoint: checkpoint({ ...metrics, completed_files, bytes, percent: Math.floor(100 * completed_files / metrics.files) }),
    }),
    finish: () => finished(id, run),
    async stop(cancelled: boolean) {
      if (cancelled || !(await store.keys('meta', IMPORT_FILE)).length) return remove(id, run);
      // A handled error (e.g. lack of space) can be retried without
      // classifying it as a process death on the next launch.
      await store.commit([
        { store: 'meta', put: { id: RUN, value: id }, expect: run },
        { store: 'meta', remove: LAST },
      ], true);
    },
    close: () => { if (context) forget(run); },
  };
}
