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
let connection: Promise<IDBPDatabase<Schema>> | null = null;

function db() {
  connection ??= openDB<Schema>('glean', 1, {
    upgrade(database) {
      for (const store of STORES) database.createObjectStore(store, { keyPath: 'id' });
    },
    blocking() {
      // Another tab is running a newer version; let it upgrade.
      void connection?.then((open) => open.close());
      connection = null;
    },
    terminated() {
      connection = null;
    },
  }).catch((error) => {
    connection = null;
    throw error;
  });
  return connection;
}

export const readAll = async <K extends StoreName>(store: K): Promise<Stores[K][]> => (await db()).getAll(store) as Promise<Stores[K][]>;
export const readOne = async <K extends StoreName>(store: K, id: string): Promise<Stores[K] | undefined> => (await db()).get(store, id) as Promise<Stores[K] | undefined>;

/** Applies every change in one transaction: all of them are kept, or none. */
export async function commit(changes: Change[]): Promise<void> {
  if (!changes.length) return;
  const tx = (await db()).transaction([...new Set(changes.map((change) => change.store))], 'readwrite');
  try {
    for (const change of changes) {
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
