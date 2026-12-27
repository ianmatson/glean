import { usage, type CloudUsage } from './cloud-usage';
import { Changed, type Change, type Store } from './db';
import { mergeAttempts } from './recall-history';
import { downloadManifest, localManifest, materialize, meta, sendManifest, separateFiles, type Manifest, type Progress } from './sync-files';
import { reconcile, type Rows } from './sync-merge';
import { Cloud, SyncError } from './sync-wire';

const EMPTY: Manifest = { version: 1, rows: { languages: [], lessons: [], items: [], clips: [] }, files: [] };
// Only skip rebuilding a manifest we've checked during this page lifetime.
// A previous app version may have edited the DB without advancing its stamp.
const clean = new WeakMap<Store, { key: string; mediaBytes: number }>();
const mediaBytes = (snapshot: Manifest) => snapshot.files.reduce((sum, file) => sum + file.size, 0);
// Both limits apply. Multiple clips can share one physical block, and
// physical storage also includes the compressed manifest.
function measured(storage: CloudUsage | null, logical: number) {
  return storage && logical > storage.usedBytes ? usage(logical, storage.limitBytes) : storage;
}

const BASE = 'cloud-base';
const PENDING = 'cloud-pending';
const clear: Change = { store: 'meta', remove: PENDING };
type Base = { revision: number; snapshot: Manifest };
type Pending = { revision: number; write: string; snapshot: Manifest };
const baseRow = (revision: number, snapshot: Manifest) => meta(BASE, JSON.stringify({ revision, snapshot }));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function difference(local: Rows, merged: Rows) {
  const changes: Change[] = [];
  for (const store of ['languages', 'lessons', 'items', 'clips'] as const) {
    const before = new Map(local[store].map(row => [row.id, row]));
    for (const row of merged[store]) {
      if (!same(before.get(row.id), row)) changes.push({ store, put: row } as Change);
      before.delete(row.id);
    }
    for (const remove of before.keys()) changes.push({ store, remove } as Change);
  }
  if (merged.lessons.some(lesson => lesson.sample)) changes.push(meta('sample-added', true));
  return changes;
}

// A device running a build from before Recall can publish a valid snapshot
// without the optional histories. Even a clean receiver should keep its own
// dated attempts on surviving items. Never resurrect a deleted word.
function receiveRows(local: Rows, incoming: Rows): Rows {
  const histories = new Map(local.items.filter(item => item.recall?.length).map(item => [item.id, item]));
  if (!histories.size) return incoming;
  const items = incoming.items.map(item => {
    const ours = histories.get(item.id);
    if (!ours || ours.lessonId !== item.lessonId) return item;
    const recall = mergeAttempts(item.recall, ours.recall);
    return recall === item.recall ? item : { ...item, recall };
  });
  return { ...incoming, items };
}

type Apply = (task: () => Promise<void>) => Promise<void>;

/** One pass under a per-library Web Lock. The network never holds an
 * IndexedDB transaction or the local editor's write queue open. */
export async function synchronize(store: Store, account: string, signal: AbortSignal, progress: Progress,
  apply: Apply = task => task(), ready = () => {},
  report: (storage: CloudUsage | null) => Promise<void> = async () => {}): Promise<{ conflicts: number }> {
  let device = (await store.one('meta', 'cloud-device'))?.value;
  if (typeof device !== 'string') {
    device = crypto.randomUUID();
    await store.commit([meta('cloud-device', device)], true);
  }
  const cloud = new Cloud(account, device, signal);
  const head = await cloud.head();
  // A response may have been lost. A later save from another device cannot
  // overwrite our receipt. If the original request is still in flight, only
  // one write can win that revision. Never replay content deleted since.
  const waiting = await store.one('meta', PENDING);
  let attempts: Pending[] = waiting ? JSON.parse(String(waiting.value)) : [];
  if (attempts.length && attempts[0]!.revision < head.revision) {
    const saved = attempts.find(attempt => attempt.write === head.receipt);
    await store.commit(saved ? [baseRow(saved.revision + 1, saved.snapshot), clear] : [clear], true);
    attempts = [];
  }
  let version = await store.version();
  const cached = clean.get(store);
  if (!waiting && cached?.key === head.revision + '/' + version) {
    await report(measured(head.storage, cached.mediaBytes));
    return { conflicts: 0 };
  }
  const row = await store.one('meta', BASE);
  const base: Base = row ? JSON.parse(String(row.value)) : { revision: 0, snapshot: EMPTY };
  if (base.revision > head.revision) throw new Error('Cloud revision moved backwards');
  // Report the last committed revision even if an oversized local edit or
  // an interrupted download prevents us from finishing this pass.
  await report(base.revision === head.revision ? measured(head.storage, mediaBytes(base.snapshot)) : head.storage);
  let local = await localManifest(store, version, signal);
  let remote = base.snapshot;
  let conflicts = 0;
  if (base.revision !== head.revision) {
    ready();
    remote = await downloadManifest(cloud, head.parts);
    await report(measured(head.storage, mediaBytes(remote)));
    const incoming = separateFiles(local, remote);
    const result = same(local, base.snapshot)
      ? { rows: receiveRows(local.rows, incoming.rows), copies: new Map<string, string>(), conflicts: 0 }
      : reconcile(base.snapshot.rows, local.rows, incoming.rows);
    ready();
    const { merged, changes } = await materialize(store, cloud, local, incoming, result.rows, result.copies, progress, version);
    changes.push(...difference(local.rows, merged.rows), baseRow(head.revision, remote));
    conflicts = result.conflicts;
    if (conflicts) changes.push(meta('cloud-conflicts', Number((await store.one('meta', 'cloud-conflicts'))?.value || 0) + conflicts));
    await apply(async () => {
      signal.throwIfAborted();
      await store.commit(changes, true, version);
    });
    // Capture edits made just after applying, including any from other tabs.
    version = await store.version();
    local = await localManifest(store, version, signal);
  }

  let revision = head.revision;
  if (attempts.length || !same(local, remote)) {
    const blocks = await sendManifest(store, cloud, local, remote, progress);
    const previous = attempts.find(attempt => same(attempt.snapshot, local));
    const publication = { revision, write: previous?.write ?? crypto.randomUUID(), ...blocks };
    signal.throwIfAborted();
    if (!previous) {
      attempts.push({ revision, write: publication.write, snapshot: local });
      await store.commit([meta(PENDING, JSON.stringify(attempts))], true, version);
    } else if (version !== await store.version()) throw new Changed();
    let storage: CloudUsage | null;
    try {
      storage = await cloud.publish(publication);
    } catch (error) {
      if (!previous && error instanceof SyncError && [409, 413, 507].includes(error.status)) {
        attempts.pop();
        await store.commit([attempts.length ? meta(PENDING, JSON.stringify(attempts)) : clear], true);
      }
      throw error;
    }
    await store.commit([baseRow(++revision, local), clear], true);
    await report(measured(storage, mediaBytes(local)));
  }
  if (await store.version() !== version) throw new Changed();
  clean.set(store, { key: revision + '/' + version, mediaBytes: mediaBytes(local) });
  return { conflicts };
}
