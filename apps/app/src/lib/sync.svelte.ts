import { usage, type CloudUsage } from './cloud-usage';
import { Changed, current, FIRST, libraryName, SYNC_ENABLED } from './db';
import { read } from './device';
import { library } from './library.svelte';
import { recorder } from './recorder.svelte';
import { synchronize } from './sync-engine';
import { meta } from './sync-files';
import { SyncError } from './sync-wire';
import { report as reportError, track } from '../../../../packages/telemetry/browser';

export type SyncStatus = 'off' | 'pending' | 'syncing' | 'synced' | 'offline' | 'error' | 'full' | 'deviceFull' | 'signin';
const LAST = 'cloud-last';
const USAGE = 'cloud-usage';
const CONFLICTS = 'cloud-conflicts';
const MINUTE = 60_000;

function lastUsage(value: unknown, account: string) {
  if (typeof value !== 'string') return null;
  try {
    const cached = JSON.parse(value);
    return cached?.account === account ? usage(cached.usedBytes, cached.limitBytes) : null;
  } catch {
    return null;
  }
}

/** One signed-in library per page lifetime. No access to identity, email
 * delivery, or another library's consent is needed to schedule a pass. */
class Sync {
  status = $state<SyncStatus>('off');
  enabled = $state(false);
  usage = $state.raw<CloudUsage | null>(null);
  lastSync = $state<number | null>(null);
  conflicts = $state(0);
  progress = $state.raw<{ done: number; total: number } | null>(null);

  #id = '';
  #check = async () => {};
  #active?: AbortController;
  #timer?: ReturnType<typeof setTimeout>;
  #retry = 3000;
  #dirty = false;
  #reportedFailure = false;
  #since = 0;
  #channel?: BroadcastChannel;

  async start(id: string, check: () => Promise<void>) {
    this.#id = id;
    this.#check = check;
    library.changed = (practice) => {
      if (!this.enabled) return;
      this.#dirty = true;
      if (this.#active) return;
      this.status = navigator.onLine ? 'pending' : 'offline';
      this.#since ||= Date.now();
      // Batch quick practice answers into one revision, with a bound on
      // how long a continuous session can postpone an upload.
      this.#schedule(Math.min(practice ? 15_000 : 2500, this.#since + MINUTE - Date.now()));
    };
    if (typeof BroadcastChannel !== 'undefined') {
      this.#channel = new BroadcastChannel(libraryName() + '-sync');
      this.#channel.onmessage = () => void this.#refresh().catch(() => { this.status = 'error'; });
    }
    // Account.start owns the online event and checks for expired sessions.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.#schedule(200);
    });
    addEventListener('offline', () => {
      this.#active?.abort();
      if (this.enabled) this.status = 'offline';
    });
    await this.#refresh().catch(() => { this.status = 'error'; });
  }

  stop() {
    this.#id = '';
    this.usage = null;
    this.#active?.abort();
    this.#channel?.close();
    clearTimeout(this.#timer);
  }

  async #refresh() {
    const account = this.#id;
    const [enabled, last, conflicts, cached] = await Promise.all([SYNC_ENABLED, LAST, CONFLICTS, USAGE].map(id => current().one('meta', id)));
    if (!account || account !== this.#id) return;
    this.usage = lastUsage(cached?.value, account);
    const wasOn = this.enabled;
    this.enabled = enabled?.value === true;
    this.lastSync = Number(last?.value) || null;
    this.conflicts = Number(conflicts?.value) || 0;
    if (!this.enabled) {
      this.#active?.abort();
      clearTimeout(this.#timer);
      this.status = 'off';
    } else if (!wasOn) {
      this.status = navigator.onLine ? 'pending' : 'offline';
      this.#schedule(100);
    }
  }

  async #set(change: ReturnType<typeof meta>) {
    try {
      await current().commit([change], true);
      await this.#refresh();
      this.#channel?.postMessage('updated');
    } catch {
      this.status = 'error';
    }
  }

  enable = () => this.#set(meta(SYNC_ENABLED, true));
  pause = () => {
    this.#active?.abort();
    return this.#set(meta(SYNC_ENABLED, false));
  };
  dismissConflicts = () => { void this.#set(meta(CONFLICTS, 0)); };

  #schedule(delay: number) {
    if (!this.#id || !this.enabled) return;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.#pass(false), delay);
  }

  now = () => this.#pass(true);

  async #pass(manual: boolean) {
    if (!this.#id || !this.enabled || this.#active) return;
    clearTimeout(this.#timer);
    if (!navigator.onLine) {
      this.status = 'offline';
      return;
    }
    if (!manual && document.hidden && !this.#dirty) return;
    const controller = this.#active = new AbortController();
    const { signal } = controller;
    let next = MINUTE;
    this.#dirty = false;
    this.#since = 0;
    try {
      await navigator.locks.request(libraryName() + '-sync', { signal }, async () => {
        const device = await read();
        const store = current();
        if (device.account !== this.#id || (device.first === this.#id) !== (store.name === FIRST)) return;
        // A suspended tab can miss the message about a pause. Recheck under
        // the same lock as the transfer and stop scheduling polls here too.
        if ((await store.one('meta', SYNC_ENABLED))?.value !== true) return this.#refresh();
        if (manual || this.status !== 'synced') this.status = 'syncing';
        // Never replace an actively edited row or a recording's destination.
        const ready = () => {
          this.status = 'syncing';
          if (recorder.busy || recorder.rescued || document.activeElement?.matches('input, textarea, [contenteditable=true]')) throw new Changed();
        };
        const progress = (done: number, total: number) => {
          this.status = 'syncing';
          this.progress = { done, total };
        };
        const report = async (value: CloudUsage | null) => {
          signal.throwIfAborted();
          if (this.usage?.usedBytes === value?.usedBytes && this.usage?.limitBytes === value?.limitBytes) return;
          this.usage = value;
          // A full device should never block an upload just to cache the meter.
          const change = value ? meta(USAGE, JSON.stringify({ account: this.#id, ...value })) : { store: 'meta' as const, remove: USAGE };
          await store.commit([change]).catch(() => {});
        };
        await synchronize(store, this.#id, signal, progress, save =>
          library.applyCloud(() => navigator.locks.request(store.name + '-recording', { mode: 'shared', ifAvailable: true }, async lock => {
            if (!lock || (await store.keys('meta', 'recording-draft')).length) throw new Changed();
            ready();
            await save();
          })), ready, report);
        signal.throwIfAborted();
        const at = Date.now();
        await store.commit([meta(LAST, at)]);
        this.lastSync = at;
        this.status = 'synced';
        if (this.#reportedFailure) track('sync_recovered');
        this.#reportedFailure = false;
        this.#retry = 3000;
        this.#channel?.postMessage('updated');
      });
    } catch (error) {
      if (signal.aborted) return;
      const code = error instanceof SyncError ? error.status : 0;
      if (error instanceof Changed || code === 409 || code === 404) {
        this.status = 'pending';
        next = 2500;
      } else if (code === 401 || code === 403) {
        this.status = 'signin';
        void this.#check();
      } else if (code === 507 || code === 413) this.status = 'full';
      else if (error instanceof DOMException && error.name === 'QuotaExceededError') this.status = 'deviceFull';
      else {
        this.status = !navigator.onLine || error instanceof TypeError ? 'offline' : 'error';
        next = code === 429 ? MINUTE : this.#retry;
        this.#retry = Math.min(MINUTE, this.#retry * 2);
      }
      if (!this.#reportedFailure && (this.status === 'error' || this.status === 'deviceFull' || this.status === 'full')) {
        this.#reportedFailure = true;
        track('sync_failed', { status: code });
        reportError('sync', error);
      }
    } finally {
      this.#active = undefined;
      this.progress = null;
      if (this.#id && this.enabled) {
        this.conflicts = Number((await current().one('meta', CONFLICTS).catch(() => null))?.value) || 0;
        if (this.#dirty && navigator.onLine) {
          next = 1600;
          this.status = 'pending';
        }
        this.#schedule(next);
      }
    }
  }
}

export const sync = new Sync();
