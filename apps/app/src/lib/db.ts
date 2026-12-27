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
/** Everyone else has one of their own, named after an id that says nothing about them. */
export const libraryOf = (account: string) => `glean-${account}`;

/** One library on this device. */
export class Store {
  #connection: Promise<IDBPDatabase<Schema>> | null = null;

  constructor(readonly name: string) {}

  #db() {
    this.#connection ??= openDB<Schema>(this.name, 1, {
      upgrade(database) {
        for (const store of STORES) database.createObjectStore(store, { keyPath: 'id' });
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

  /** Everything but the files, as it is at one moment. */
  async rows() {
    const tx = (await this.#db()).transaction(['languages', 'lessons', 'items', 'clips']);
    const all = <K extends 'languages' | 'lessons' | 'items' | 'clips'>(store: K) => tx.objectStore(store).getAll() as Promise<Stores[K][]>;
    const [languages, lessons, items, clips] = await Promise.all([all('languages'), all('lessons'), all('items'), all('clips')]);
    return { languages, lessons, items, clips };
  }

  /**
   * Applies every change in one transaction: all of them are kept, or none.
   * `lasting` waits until they would survive the power going out as well, for
   * when the only other copy is about to go.
   */
  async commit(changes: Change[], lasting = false): Promise<void> {
    if (!changes.length) return;
    const tx = (await this.#db()).transaction([...new Set(changes.map((change) => change.store))], 'readwrite', { durability: lasting ? 'strict' : 'default' });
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

function current(): Store {
  if (!chosen) throw new Error('No library is open.');
  return chosen;
}

export const libraryName = () => current().name;
export const readRows = () => current().rows();
export const readAll = async <K extends StoreName>(store: K) => current().all(store);
export const readOne = async <K extends StoreName>(store: K, id: string) => current().one(store, id);
export const commit = async (changes: Change[], lasting = false) => current().commit(changes, lasting);
