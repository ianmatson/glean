import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

/**
 * Who this browser is signed in as, and whose library is whose. It knows
 * accounts by an id that says nothing about them. No address is written down.
 */
export interface Device {
  account: string | null;
  /** Goes up each time someone signs in or out, so an answer to a question from before then can be told apart. */
  turn: number;
  /** Signed out here, and the server may not know yet. */
  leaving: string[];
  /** Whose the library from before accounts is. Decided once. */
  first: string | null;
  /** Accounts that were asked about that library and left it alone. */
  declined: string[];
}

interface Schema extends DBSchema {
  device: { key: string; value: Device & { id: 'this' } };
}

let connection: Promise<IDBPDatabase<Schema>> | null = null;

function db() {
  const reset = () => void (connection = null);
  connection ??= openDB<Schema>('glean-device', 1, {
    upgrade: (database) => void database.createObjectStore('device', { keyPath: 'id' }),
    blocking: (_from, _to, event) => ((event.target as IDBDatabase).close(), reset()),
    terminated: reset,
  }).catch((error) => {
    reset();
    throw error;
  });
  return connection;
}

const known = (row?: Device): Device => ({ account: null, turn: 0, leaving: [], first: null, declined: [], ...row });

export const read = async (): Promise<Device> => known(await (await db()).get('device', 'this'));

/** Changes it in one step that no other tab can come in the middle of. */
export async function change(edit: (device: Device) => void): Promise<Device> {
  const tx = (await db()).transaction('device', 'readwrite');
  const device = known(await tx.store.get('this'));
  edit(device);
  await Promise.all([tx.store.put({ ...device, id: 'this' }), tx.done]);
  return device;
}
