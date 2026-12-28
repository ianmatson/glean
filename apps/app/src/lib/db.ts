import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Clip, Item, Language, Lesson, StoredBlob } from './types';

export interface Stores {
  languages: Language;
  lessons: Lesson;
  items: Item;
  clips: Clip;
  blobs: StoredBlob;
  meta: { id: string; value: string | number | boolean };
}
export type StoreName = keyof Stores;

type Schema = DBSchema & { [K in StoreName]: { key: string; value: Stores[K] } };

export type Change = { [K in StoreName]: { store: K; put: Stores[K] } | { store: K; remove: string } }[StoreName];

const STORES: StoreName[] = ['languages', 'lessons', 'items', 'clips', 'blobs', 'meta'];

/** The library from before there were accounts. Whoever takes it on goes on using it right where it is. */
export const FIRST = 'glean';
export const SYNC_ENABLED = 'cloud-enabled';
/** Everyone else has one of their own, named after an id that says nothing about them. */
export const libraryOf = (account: string) => `glean-${account}`;

export class Changed extends Error {
  override name = 'Changed';
  constructor() { super('The library changed in another tab. Please try again.'); }
}

/** One library on this device. */
export class Store {
  #connection: Promise<IDBPDatabase<Schema>> | null = null;

  constructor(readonly name: string) {}

  #db() {
    this.#connection ??= openDB<Schema>(this.name, 1, {
      upgrade(database, oldVersion, _newVersion, tx) {
        for (const store of STORES) database.createObjectStore(store, { keyPath: 'id' });
        // Seed the preference atomically, before any tab can write a lesson.
        // A missing preference in an older library means it was local-only.
        // The pre-account library stays local even after a delayed claim.
        if (oldVersion === 0 && database.name !== FIRST) {
          tx.objectStore('meta').add({ id: SYNC_ENABLED, value: true }).catch(() => {}); // open fails if the transaction aborts
        }
      },
      // Another tab is running a newer version; let it upgrade.
      blocking: () => void this.close(),
      terminated: () => void (this.#connection = null),
    }).catch((error) => {
      this.#connection = null;
      throw error;
    });
    return this.#connection;
  }

  all = async <K extends StoreName>(store: K): Promise<Stores[K][]> => (await this.#db()).getAll(store) as Promise<Stores[K][]>;
  one = async <K extends StoreName>(store: K, id: string): Promise<Stores[K] | undefined> => (await this.#db()).get(store, id) as Promise<Stores[K] | undefined>;

  async keys(store: StoreName, prefix: string) {
    return (await this.#db()).getAllKeys(store, IDBKeyRange.bound(prefix, prefix + '\uffff')) as Promise<string[]>;
  }

  async metadata(prefix: string) {
    return (await this.#db()).getAll('meta', IDBKeyRange.bound(prefix, prefix + '\uffff')) as Promise<Stores['meta'][]>;
  }

  /** A cheap precondition on a later transaction, including edits from other tabs. */
  async version() {
    return String((await this.one('meta', 'write-id'))?.value ?? '');
  }

  /** Incoming bytes are durable before the rows that refer to them. A crash
   * leaves an unreferenced file that a retry can reuse, never a broken row. */
  async stage(blob: StoredBlob, parts: string[]) {
    const tx = (await this.#db()).transaction(['blobs', 'meta'], 'readwrite', { durability: 'strict' });
    if (!(await tx.objectStore('blobs').getKey(blob.id))) {
      tx.objectStore('blobs').add(blob).catch(() => {}); // tx.done reports quota errors
      for (const part of parts) tx.objectStore('blobs').delete('part:' + part).catch(() => {});
      tx.objectStore('meta').put({ id: 'incoming:' + blob.id, value: true }).catch(() => {});
    } else {
      await tx.done;
      throw new Changed();
    }
    await tx.done;
  }

  /** Everything but the files, as it is at one moment. */
  async rows() {
    return (await this.snapshot()).rows;
  }

  async snapshot() {
    const tx = (await this.#db()).transaction(['languages', 'lessons', 'items', 'clips', 'meta']);
    const all = <K extends 'languages' | 'lessons' | 'items' | 'clips'>(store: K) => tx.objectStore(store).getAll() as Promise<Stores[K][]>;
    const [languages, lessons, items, clips, stamp] = await Promise.all([all('languages'), all('lessons'), all('items'), all('clips'), tx.objectStore('meta').get('write-id')]);
    return { rows: { languages, lessons, items, clips }, version: String(stamp?.value ?? '') };
  }

  /**
   * Applies every change in one transaction: all of them are kept, or none.
   * `lasting` waits until they would survive the power going out as well, for
   * when the only other copy is about to go.
   */
  async commit(changes: Change[], lasting = false, expected?: string, stamp?: string): Promise<void> {
    if (!changes.length) return;
    const listed = changes.some(({ store }) => store !== 'blobs' && store !== 'meta');
    const stores = new Set(changes.map((change) => change.store));
    const modifiesMedia = changes.some(c => c.store === 'blobs' && 'remove' in c && !/^(draft-|part:)/.test(c.remove));
    if (expected !== undefined || listed || stores.has('blobs')) stores.add('meta');
    const tx = (await this.#db()).transaction([...stores], 'readwrite', { durability: lasting ? 'strict' : 'default' });
    try {
      if (expected !== undefined && ((await tx.objectStore('meta').get('write-id'))?.value ?? '') !== expected) throw new Changed();
      if (listed || modifiesMedia) tx.objectStore('meta').put({ id: 'write-id', value: stamp ?? crypto.randomUUID() }).catch(() => {});
      for (const change of changes) {
        if (change.store === 'blobs') {
          const id = 'put' in change ? change.put.id : change.remove;
          tx.objectStore('meta').delete('fingerprint:' + id).catch(() => {});
        }
        const store = tx.objectStore(change.store);
        const request = 'put' in change ? store.put(change.put) : store.delete(change.remove);
        request.catch(() => {}); // reported once, through tx.done
      }
    } catch (error) {
      tx.done.catch(() => {});
      tx.abort();
      throw error;
    }
    await tx.done;
  }

  async close() {
    const open = this.#connection;
    this.#connection = null;
    (await open)?.close();
  }
}

/** A library that's already here. Looking for one never makes it. */
export async function find(name: string): Promise<Store | null> {
  let missing = false;
  try {
    const database = await openDB(name, undefined, {
      upgrade(_database, _from, _to, tx) {
        missing = true;
        tx.done.catch(() => {});
        tx.abort();
      },
    });
    database.close();
  } catch (error) {
    if (missing) return null;
    throw error;
  }
  return new Store(name);
}

let chosen: Store | null = null;

/**
 * Picks the library for this visit. There is only ever one: another account's
 * opens after starting over, so nothing of one person's is still in memory
 * when the next one arrives.
 */
export function choose(name: string) {
  if (chosen && chosen.name !== name) throw new Error('A different library is already open.');
  chosen ??= new Store(name);
}

export function current(): Store {
  if (!chosen) throw new Error('No library is open.');
  return chosen;
}

export const libraryName = () => current().name;
export const readRows = () => current().rows();
export const readAll = async <K extends StoreName>(store: K) => current().all(store);
export const readOne = async <K extends StoreName>(store: K, id: string) => current().one(store, id);
export const commit = async (changes: Change[], lasting = false) => current().commit(changes, lasting);
