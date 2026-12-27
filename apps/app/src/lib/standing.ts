import { sync, type SyncStatus } from './sync.svelte';

export type Standing = SyncStatus | 'paused';

/** Where sync stands on this device. Being off after having run here is a pause. */
export const standing = (): Standing => (sync.enabled ? (sync.status === 'off' ? 'pending' : sync.status) : sync.lastSync === null ? 'off' : 'paused');

/** The same in words: a few for the top of a screen, more for Settings. */
export const SAYS: Record<Standing, { short: string; title: string; detail?: string }> = {
  off: { short: 'Sync off', title: 'Off on this device', detail: 'Changes you make here stay in this browser until you turn on sync.' },
  paused: { short: 'Sync paused', title: 'Paused', detail: 'New changes stay here until you resume. Your cloud copy is still available.' },
  pending: { short: 'Waiting to sync', title: 'Waiting to sync' },
  syncing: { short: 'Syncing…', title: 'Syncing…' },
  synced: { short: 'Synced', title: 'Up to date' },
  offline: { short: 'Offline', title: 'Waiting for a connection', detail: 'You can keep working. Glean will sync when it’s open and online.' },
  error: { short: 'Not synced', title: 'Sync isn’t working right now', detail: 'Your changes are saved here. Glean will retry while it’s open.' },
  full: { short: 'Account full', title: 'Your account is out of space', detail: 'New changes haven’t synced. Back up your library before deleting photos or recordings to make space.' },
  deviceFull: { short: 'Device full', title: 'This device is out of space', detail: 'Free up space on this device, then try again.' },
  signin: { short: 'Sign in to sync', title: 'Sign in again to sync', detail: 'Your lessons are still on this device.' },
};

const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });
/** The time if it was today, or else the date. It never has to count up while someone is reading it. */
export const when = (at: number) => (new Date(at).toDateString() === new Date().toDateString() ? `at ${time.format(at)}` : `on ${day.format(at)}`);
