import { tick } from 'svelte';
import { alone, ApiError, logout, sendCode, session, verify, type Person } from './api';
import { before, type Before } from './before';
import { choose, FIRST, libraryName, libraryOf, withMediaLock } from './db';
import { change, read, type Device } from './device';
import { immerseCopy } from './immerse-copy';
import { pendingImport, recoverImports } from './immerse-recovery';
import { join } from './join';
import { library } from './library.svelte';
import { notice } from './notice.svelte';
import { prefs } from './prefs.svelte';
import { recorder } from './recorder.svelte';
import { sync } from './sync.svelte';
import { router } from './route.svelte';

/** A code that's on its way, or already there. */
export interface Sent {
  email: string;
  at: number;
  /** When another can be sent. */
  next: number;
  /** Wrong guesses so far. The server allows five. */
  tries: number;
}
type Why = 'out' | 'ended' | 'other' | 'moved';

const HOUR = 3_600_000;
/** How long a code works. */
export const CODE_LIFE = 600_000;
export const CODE_TRIES = 5;
const SENT = 'glean-sent';
const WHY = 'glean-why';

/** This tab's own memory. It's gone with the tab, and other tabs can't see it. */
const tab = {
  take<T>(key: string): T | null {
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? 'null') as T | null;
    } catch {
      return null;
    }
  },
  put(key: string, value: unknown) {
    try {
      if (value === null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Then a reload starts the step again.
    }
  },
};

const nameFor = ({ first }: Device, id: string) => (first === id ? FIRST : libraryOf(id));
/** An address the way the server writes it. */
const plain = (email: string) => email.trim().toLowerCase();

/**
 * Who is signed in here, and which library that opens. The device remembers,
 * so it works without a connection. Every tab goes by what the device says,
 * and only a clear answer from the server changes that.
 */
class Account {
  /** `out`: nobody is signed in. `asking`: there's earlier work to decide about. `in`: their library is open. */
  place = $state<'opening' | 'out' | 'asking' | 'joining' | 'in' | 'closing' | 'broken'>('opening');
  /** Only ever in memory. Unknown after opening without a connection. */
  email = $state('');
  /** Why this tab's library is about to close. Whoever is in the middle of a recording finishes it first. */
  closing = $state<Why | null>(null);
  /** Why it did, last time. */
  closed = $state<Why | null>(null);
  /** What this device has seen before: nobody, someone from before accounts, or someone who signed in. */
  seen = $state<'nobody' | 'earlier' | 'someone'>('nobody');
  earlier = $state.raw<Before | null>(null);
  sent = $state.raw<Sent | null>(null);
  /** Runs once the library is there and before it's shown. */
  arriving: () => Promise<void> = async () => {};

  #id: string | null = null;
  /** Bind account-specific requests to this tab, even if its cookie changes in another. */
  get activeId() {
    return this.place === 'in' && !this.closing ? this.#id : null;
  }

  /** The turn in which the server said the session was over. */
  #ended = -1;
  /** Whose library this tab had open before it started over. */
  #before: string | null = null;
  #answered = 0;
  #asking: AbortController | null = null;
  #expiry: ReturnType<typeof setTimeout> | undefined;
  #channel: BroadcastChannel | null = null;
  #steps: Promise<unknown> = Promise.resolve();

  async start() {
    const last = tab.take<{ why: Why; id: string }>(WHY);
    tab.put(WHY, null);
    this.closed = last?.why ?? null;
    this.#before = last?.id ?? null;
    const sent = tab.take<Sent>(SENT);
    this.remember(sent && Date.now() - sent.at < CODE_LIFE ? sent : null);
    this.#channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('glean-account');
    if (this.#channel) this.#channel.onmessage = () => void this.look();
    addEventListener('online', () => {
      this.#first(); // a question from before that may never get its answer
      void this.check().then(() => sync.now());
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      void this.look();
      if (Date.now() - this.#answered > HOUR) void this.check();
    });
    await this.look();
    void this.check();
  }

  /** One thing at a time, so news from another tab can't cross what this one is doing. */
  #step(task: () => Promise<void>) {
    const next = this.#steps.then(task).catch(() => {
      if (this.place !== 'in') this.place = 'broken';
    });
    this.#steps = next;
    return next;
  }

  /** Shows what's next. From a screen that's already up, in one move. */
  async #show(place: typeof this.place) {
    if (this.place === 'opening') this.place = place;
    else await router.turn(() => (this.place = place));
  }

  /** Goes by what the device says now, whichever tab changed it. */
  look = () => this.#step(async () => {
    this.remember(this.sent); // or no longer, if the device has been asleep
    if (this.place === 'broken' || this.place === 'closing') return;
    const now = await read();
    if (now.account !== this.#id) {
      if (this.#id) this.closing = now.account ? 'other' : 'out';
      else if (now.account) await this.#enter(now, now.account);
    } else if (!this.#id) {
      if (this.place !== 'opening') return;
      this.seen = now.turn ? 'someone' : (await before().catch(() => null)) ? 'earlier' : 'nobody';
      await this.#show('out');
    } else if (this.place === 'asking') await this.#enter(now, this.#id);
    // Someone has settled whose the earlier work is since this tab opened.
    else if (nameFor(now, this.#id) !== libraryName()) this.closing = 'moved';
    // Signed in again before this tab got round to closing.
    else if (this.closing !== 'ended' || now.turn !== this.#ended) this.closing = null;
  });

  async #enter(device: Device, id: string) {
    this.#id = id;
    this.remember(null);
    if (!device.first && !device.declined.includes(id)) {
      this.earlier = await before();
      if (this.earlier) return this.place === 'asking' ? undefined : this.#show('asking');
    }
    const name = await this.#hold(id);
    choose(name);
    await Promise.all([library.load(), prefs.load()]);
    const problem = name === FIRST ? await this.#join(libraryOf(id)) : '';
    await router.unstep();
    // What someone else had open is no place to start.
    if (this.closed === 'ended' && this.#before !== id) router.refine('#/');
    await this.arriving();
    recoverImports();
    await sync.start(id, () => this.check());
    await this.#show('in');
    if (problem) notice.show(problem);
    else if (this.closed === 'moved') notice.show('Your earlier lessons are in your library now.');
    this.closed = null;
  }

  /** Which library to open. It's held for as long as this tab is there, so nobody clears it away while it's in use. */
  async #hold(id: string): Promise<string> {
    const name = nameFor(await read(), id);
    const locks = globalThis.navigator?.locks;
    if (!locks) return name;
    let release = () => {};
    await new Promise<void>((ready) => {
      const task = () => new Promise<void>((done) => {
        release = done;
        ready();
      });
      locks.request(`${name}-open`, { mode: 'shared', ifAvailable: true }, task).catch(() => ready());
    });
    // Someone may have taken the earlier work on just now. Then that's the one to open, and this one is on its way out.
    if (nameFor(await read(), id) === name) return name;
    release();
    return this.#hold(id);
  }

  /** Gives what to say if not everything could come along. Nothing is lost: it's still where it was. */
  async #join(own: string): Promise<string> {
    try {
      await join(own, library, () => {
        if (this.place === 'opening') this.place = 'joining';
      });
      return '';
    } catch (error) {
      return error instanceof DOMException && error.name === 'QuotaExceededError'
        ? 'This device is out of space, so some of your work couldn’t be added yet. It’s safe. Make some room, and Glean will try again the next time it opens.'
        : 'Some of your work couldn’t be added yet. It’s safe on this device, and Glean will try again the next time it opens.';
    }
  }

  #changed() {
    this.#channel?.postMessage('changed');
    return this.look();
  }

  /** Whoever signed out here is signed out on the server before anything else is asked of it. */
  #ask<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    return alone(async () => {
      for (const id of (await read()).leaving) {
        await logout(id, signal);
        await change((device) => void (device.leaving = device.leaving.filter((other) => other !== id)));
      }
      return task();
    });
  }

  /** Asks the server who this browser is signed in as. No answer, or an odd one, changes nothing. */
  async check() {
    if (this.#asking || this.place === 'broken') return;
    const asking = (this.#asking = new AbortController());
    let turn = 0;
    let person: Person | null;
    try {
      person = await this.#ask(async () => {
        ({ turn } = await read());
        return session(asking.signal);
      }, asking.signal);
    } catch {
      return;
    } finally {
      if (this.#asking === asking) this.#asking = null;
    }
    this.#answered = Date.now();
    if (person) return void ((await this.#admit(person, turn)) && (await this.#changed()));
    await this.#step(async () => {
      if (!this.#id || (await read()).turn !== turn) return;
      this.#ended = turn;
      this.closing = 'ended';
    });
  }

  /** Writes down who is signed in now. Says whether that's news. */
  async #admit({ id, email }: Person, turn?: number): Promise<boolean> {
    let news = false;
    const { account } = await change((device) => {
      // Someone signed in or out while this was being asked. That counts, not this.
      if (turn !== undefined && (device.turn !== turn || device.account === id)) return;
      news = true;
      device.turn++;
      device.account = id;
      device.leaving = device.leaving.filter((other) => other !== id);
    });
    if (account === id) this.email = email;
    return news;
  }

  /** What matters now goes before anything still being asked in the background. */
  #first() {
    this.#asking?.abort();
    this.#asking = null;
  }

  async send(email: string) {
    this.#first();
    try {
      const wait = await this.#ask(() => sendCode(email));
      this.remember({ email, at: Date.now(), next: Date.now() + wait * 1000, tries: 0 });
    } catch (error) {
      if (this.sent?.email === email && error instanceof ApiError && error.wait) this.remember({ ...this.sent, next: Date.now() + error.wait * 1000 });
      throw error;
    }
  }

  /** Remembered while someone goes to look at their email, which can reload this tab. Once its code has run out, only the screen that's up still knows. */
  remember(sent: Sent | null) {
    this.sent = sent;
    clearTimeout(this.#expiry);
    const left = sent ? sent.at + CODE_LIFE - Date.now() : 0;
    tab.put(SENT, left > 0 ? sent : null);
    if (left > 0) this.#expiry = setTimeout(() => tab.put(SENT, null), left);
  }

  async enter(code: string) {
    const { email } = this.sent!;
    this.#first();
    try {
      await this.#ask(async () => {
        const person = await verify(email, code).catch(async (error: ApiError) => {
          // The answer may be all that got lost. Then whoever is in is known by this address, and nobody else will do.
          const known = error.problem === 'unreachable' ? await session().catch(() => null) : null;
          if (!known || plain(known.email) !== plain(email)) throw error;
          return known;
        });
        await this.#admit(person);
      });
    } catch (error) {
      if (this.sent && error instanceof ApiError && error.problem === 'invalid_code') this.remember({ ...this.sent, tries: this.sent.tries + 1 });
      if (!(error instanceof ApiError)) this.place = 'broken'; // there's nowhere to keep who it is
      throw error;
    }
    this.#answered = Date.now();
    await this.#changed();
  }

  /** Makes the earlier work this account's, once and for all. */
  async take() {
    const claim = () => change((device) => void (device.first ??= this.#id));
    if (this.place === 'in') {
      // Joining moves published rows and retires the old account database.
      // It must not strand an import that only exists on this device.
      await withMediaLock(async () => {
        if (await pendingImport()) throw new Error(immerseCopy.beforeClaim);
        sync.stop();
        await claim();
      });
    } else await claim();
    await this.#changed();
  }

  async decline() {
    await change((device) => void (device.declined = [...new Set([...device.declined, this.#id!])]));
    await this.#changed();
  }

  /** Earlier work this account left alone, if nobody has taken it on since. */
  async unclaimed(): Promise<Before | null> {
    return (await read()).first ? null : before();
  }

  /** Works without a connection. The server hears of it as soon as there is one. */
  async signOut() {
    sync.stop();
    const id = this.#id!;
    await change((device) => {
      if (device.account !== id) return;
      device.account = null;
      device.turn++;
      device.leaving = [...new Set([...device.leaving, id])];
    });
    await this.#changed();
  }

  /** Shuts the library in this tab, once whatever was being written is kept. Starting over clears the rest from memory. */
  async close() {
    const why = this.closing;
    if (!why || this.place === 'closing') return;
    if (why === 'ended') {
      const { account } = await change((device) => {
        if (device.turn !== this.#ended) return;
        device.account = null;
        device.turn++;
      });
      if (account === this.#id) return void (this.closing = null);
      this.#channel?.postMessage('changed');
    }
    sync.stop();
    this.place = 'closing';
    await tick(); // screens hand over what's typed as they go
    await recorder.stop().catch(() => {});
    await library.settled();
    await prefs.save();
    tab.put(WHY, { why, id: this.#id });
    // Someone who has to sign in again comes back to where they were.
    if (why !== 'ended') router.refine('#/');
    location.reload();
  }
}

export const account = new Account();
