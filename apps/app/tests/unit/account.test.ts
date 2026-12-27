import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import type { Before } from '../../src/lib/before';

const ANA = { id: '6b1f0a52-3c7d-4e2b-9a40-0d5e8c1f2a31', email: 'ana@example.org' };
const BEN = { id: 'c2d94e10-8f35-4b6a-b1c7-5e0a7d3f9b24', email: 'ben@example.org' };
const CODE_LIFE = 600_000;

/** The account server, and the one cookie this browser holds. */
class Server {
  session: typeof ANA | null = null;
  asked: string[] = [];
  syncs: string[] = [];
  down: '' | 'offline' | 'error' | 'portal' = '';
  /** Nothing gets there or comes back, until whoever asked gives up. */
  stuck = false;
  /** Keeps an answer back until it's let go. */
  held: Record<string, Promise<void> | undefined> = {};
  code = '123456';

  fetch = async (url: string, init: RequestInit = {}) => {
    // A fresh browser checks for a cloud library on its own. Record those
    // requests separately so the order of sign-in/out calls remains visible.
    if (url.startsWith('/api/sync/')) {
      const account = new Headers(init.headers).get('X-Glean-Account')!;
      this.syncs.push(account);
      if (this.down) throw new TypeError('Failed to fetch');
      if (account !== this.session?.id) return new Response(null, { status: 403 });
      return url === '/api/sync/head'
        ? Response.json({ revision: 0, parts: [], receipt: null })
        : new Response(null, { status: 503 }); // full transfers are tested in sync-recovery
    }
    const what = url.replace('/api/auth/', '');
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, string>) : {};
    this.asked.push(what === 'logout' ? `logout ${body.accountId === ANA.id ? 'ana' : 'ben'}` : what);
    if (init.signal?.aborted) throw new DOMException('', 'AbortError');
    if (this.stuck) return new Promise<Response>((_, give) => init.signal!.addEventListener('abort', () => give(new DOMException('', 'AbortError'))));
    if (this.down === 'offline') throw new TypeError('Failed to fetch');
    if (this.down === 'error') return new Response('<h1>502</h1>', { status: 502 });
    if (this.down === 'portal') return new Response('<h1>Welcome to the hotel</h1>', { status: 200 });
    const answer = this.#answer(what, body);
    const held = this.held[what];
    if (held) await Promise.race([held, new Promise((_, give) => init.signal!.addEventListener('abort', () => give(new DOMException('', 'AbortError'))))]);
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  };

  #answer(what: string, body: Record<string, string>) {
    if (what === 'session') return { status: 200, body: { account: this.session } };
    if (what === 'code') return { status: 200, body: { sent: true, retryAfter: 60 } };
    if (what === 'logout') {
      if (this.session?.id === body.accountId) this.session = null;
      return { status: 200, body: { account: null } };
    }
    if (body.code !== this.code) return { status: 400, body: { error: 'invalid_code' } };
    this.session = body.email === ANA.email ? ANA : BEN;
    return { status: 200, body: { account: this.session } };
  }
}

let server: Server;
let reloaded: number;
/** What the last tab does when its connection comes back. */
let online: () => void;
/** The libraries that tabs have open, which a tab lets go of when it closes. */
let open: string[];
/** The ones being cleared away, which no tab can open. */
let clearing: string[];
/** Something another tab does just before a library is opened, or taken to be cleared. */
let meanwhile: { opening?: () => unknown; clearing?: () => unknown };
const { locks } = navigator;
const request = async (name: string, options: LockOptions, task: (lock: Lock | null) => Promise<unknown>) => {
  if (!name.endsWith('-open')) return locks.request(name, options, task);
  const shared = options.mode === 'shared';
  const held = shared ? open : clearing;
  const when = shared ? 'opening' : 'clearing';
  const first = meanwhile[when];
  delete meanwhile[when];
  await first?.();
  if (clearing.includes(name) || (!shared && open.includes(name))) return task(null);
  held.push(name);
  try {
    return await task({ name } as Lock);
  } finally {
    held.splice(held.indexOf(name), 1);
  }
};

const { BroadcastChannel: Channel } = globalThis;

/** Another tab, or the same one after a reload: nothing in memory, and the same device. */
async function load(stored = new Map<string, string>()) {
  vi.resetModules();
  const channels: BroadcastChannel[] = [];
  vi.stubGlobal('BroadcastChannel', class extends Channel { constructor(name: string) { super(name); channels.push(this); } });
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value), removeItem: (key: string) => void stored.delete(key) });
  const { account } = await import('../../src/lib/account.svelte');
  const { library } = await import('../../src/lib/library.svelte');
  const db = await import('../../src/lib/db');
  const device = await import('../../src/lib/device');
  const { prefs } = await import('../../src/lib/prefs.svelte');
  const { notice } = await import('../../src/lib/notice.svelte');
  const { recorder } = await import('../../src/lib/recorder.svelte');
  const { sync } = await import('../../src/lib/sync.svelte');
  onTestFinished(() => {
    sync.stop();
    channels.forEach((channel) => channel.close());
  });
  return { account, library, db, device, prefs, notice, recorder, stored, channels, sync };
}
type Tab = Awaited<ReturnType<typeof load>>;
async function start(...tabs: Tab[]) {
  await Promise.all(tabs.map(({ account }) => account.start()));
  await quiet();
}
async function tab(stored?: Map<string, string>) {
  const here = await load(stored);
  await start(here);
  return here;
}
const quiet = () => new Promise((resolve) => setTimeout(resolve, 60));
async function signIn({ account }: Tab, who = ANA) {
  await account.send(who.email);
  await account.enter('123456');
}
/** What a tab does once its library has to close, up to where it's gone. */
async function close(from: Tab) {
  await from.account.close();
  expect(from.account.place).toBe('closing');
  open.splice(open.indexOf(`${from.db.libraryName()}-open`), 1);
  from.channels.forEach((channel) => channel.close());
}
async function reload(from: Tab) {
  await close(from);
  return tab(from.stored);
}
async function leave(from: Tab) {
  await from.account.signOut();
  expect(from.account.closing).toBe('out');
  return reload(from);
}
const names = async () => (await indexedDB.databases()).map(({ name }) => name).toSorted();

/** Work from before there were accounts. */
async function earlier(title = 'Kitchen', language = 'Test language') {
  vi.resetModules();
  const { choose } = await import('../../src/lib/db');
  const { library } = await import('../../src/lib/library.svelte');
  choose('glean');
  await library.load();
  const lesson = await library.createLesson({ language, title, level: 'words' });
  const cup = await library.addItem(lesson, { cue: 'Cup', image: new Blob([new Uint8Array([9, 8, 7])], { type: 'image/jpeg' }) });
  await library.addClip(cup, new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mp4' }), 'recorded', 1.5);
  return { lesson, cup, library };
}
/** Everything in a library, to the byte. */
async function contents(name: string) {
  const { find } = await import('../../src/lib/db');
  const store = (await find(name))!;
  const rows = await Promise.all((['languages', 'lessons', 'items', 'clips', 'blobs', 'meta'] as const).map((kind) => store.all(kind)));
  await store.close();
  return JSON.stringify(rows, (_, value: unknown) => (value instanceof ArrayBuffer ? [...new Uint8Array(value)] : value));
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  server = new Server();
  reloaded = 0;
  open = [];
  clearing = [];
  meanwhile = {};
  vi.stubGlobal('navigator', { locks: { request, query: () => locks.query() }, onLine: true });
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => server.fetch(url, init));
  vi.stubGlobal('location', { hash: '', reload: () => reloaded++ });
  vi.stubGlobal('history', { state: null, replaceState() {} });
  vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal('addEventListener', (type: string, run: () => void) => { if (type === 'online') online = run; });
  vi.stubGlobal('document', { hidden: false, addEventListener() {}, querySelector: () => null });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('signing in', () => {
  it('opens nothing until there is an account, then a library named after its id alone', async () => {
    const here = await tab();
    expect(here.account.place).toBe('out');
    await expect(here.db.readAll('lessons')).rejects.toThrow('No library is open');
    await signIn(here);
    expect(here.account.place).toBe('in');
    expect(here.account.email).toBe(ANA.email);
    expect(await names()).toEqual(['glean-device', `glean-${ANA.id}`].toSorted());
    expect(JSON.stringify(await here.device.read())).not.toContain('ana@');
    expect([...here.stored.values()].join()).not.toContain('ana@');
  });

  it('opens again without a connection, and never takes a silence, an error or a stranger’s page for a sign-out', async () => {
    await signIn(await tab());
    for (const down of ['offline', 'error', 'portal'] as const) {
      server.down = down;
      const again = await tab();
      expect(again.account.place).toBe('in');
      expect(again.account.closing).toBeNull();
      expect(again.account.email).toBe('');
    }
    server.down = '';
    server.session = null;
    const ended = await tab();
    expect(ended.account.place).toBe('in'); // whoever is recording finishes first
    expect(ended.account.closing).toBe('ended');
    const after = await reload(ended);
    expect(reloaded).toBe(1);
    expect(after.account).toMatchObject({ place: 'out', closed: 'ended' });
    expect((await after.device.read()).leaving).toEqual([]);
  });

  it('says what went wrong with a code, and counts the tries', async () => {
    const here = await tab();
    await here.account.send(ANA.email);
    await expect(here.account.enter('000000')).rejects.toMatchObject({ problem: 'invalid_code' });
    expect(here.account.sent).toMatchObject({ email: ANA.email, tries: 1 });
    server.down = 'offline';
    await expect(here.account.enter('123456')).rejects.toMatchObject({ problem: 'unreachable' });
    expect(here.account.sent?.tries).toBe(1);
    // A trip to the mail app reloads the tab. The step is still there, but not in another tab.
    server.down = '';
    expect((await tab(here.stored)).account.sent?.email).toBe(ANA.email);
    expect((await tab()).account.sent).toBeNull();
  });

  it('is let in when only the answer was lost', async () => {
    const here = await tab();
    await here.account.send(ANA.email);
    const { fetch } = server;
    server.fetch = async (url, init) => {
      const answer = await fetch(url, init);
      if (url.endsWith('verify')) throw new TypeError('Failed to fetch');
      return answer;
    };
    await here.account.enter('123456');
    expect(here.account.place).toBe('in');
  });

  it('takes someone else’s session for no answer at all', async () => {
    const here = await tab();
    await here.account.send(' Ana@Example.org ');
    server.session = BEN; // this browser still has his cookie, and the code never got there
    const { fetch } = server;
    server.fetch = async (url, init) => {
      if (url.endsWith('verify')) throw new TypeError('Failed to fetch');
      return fetch(url, init);
    };
    await expect(here.account.enter('123456')).rejects.toMatchObject({ problem: 'unreachable' });
    expect(here.account).toMatchObject({ place: 'out', email: '', sent: { tries: 0 } });
    expect(await here.device.read()).toMatchObject({ account: null, turn: 0 });
    expect(await names()).toEqual(['glean-device']);
    server.session = ANA; // this time it did, and the server knows her by the address it was sent to
    await here.account.enter('123456');
    expect(here.account).toMatchObject({ place: 'in', email: ANA.email });
    expect(here.db.libraryName()).toBe(`glean-${ANA.id}`);
  });

  it('keeps the address in the tab for no longer than its code works', async () => {
    const here = await tab();
    const kept = () => here.stored.get('glean-sent') ?? '';
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    await here.account.send(ANA.email);
    vi.advanceTimersByTime(CODE_LIFE - 1);
    expect(kept()).toContain(ANA.email);
    vi.advanceTimersByTime(1);
    expect(kept()).toBe('');
    // The screen can still say that it has run out. Nothing that's done there writes it down again.
    expect(here.account.sent?.email).toBe(ANA.email);
    await expect(here.account.enter('000000')).rejects.toMatchObject({ problem: 'invalid_code' });
    expect(here.account.sent?.tries).toBe(1);
    expect(kept()).toBe('');

    // A new one has ten minutes of its own. Those pass as well while the device sleeps, when no timer runs.
    await here.account.send(ANA.email);
    expect(kept()).toContain(ANA.email);
    vi.setSystemTime(Date.now() + CODE_LIFE);
    await here.account.look();
    expect(kept()).toBe('');
    vi.useRealTimers();

    // Or while the tab isn't there.
    for (const [age, there] of [[CODE_LIFE - 5000, true], [CODE_LIFE, false]] as const) {
      const again = await tab(new Map([['glean-sent', JSON.stringify({ email: ANA.email, at: Date.now() - age, next: 0, tries: 0 })]]));
      expect(again.account.sent?.email).toBe(there ? ANA.email : undefined);
      expect(again.stored.has('glean-sent')).toBe(there);
    }
  });
});

describe('sync on a signed-in device', () => {
  it('fetches the library on sign-in and again after reconnecting from an offline start', async () => {
    const here = await tab();
    expect(server.syncs).toEqual([]);
    await signIn(here);
    await vi.waitFor(() => expect(here.sync.status).toBe('synced'));
    expect(server.syncs).toEqual([ANA.id]);
    expect(await here.db.readOne('meta', 'cloud-enabled')).toMatchObject({ value: true });

    // A restart while offline must keep the preference and wait for a connection.
    vi.stubGlobal('navigator', { locks: navigator.locks, onLine: false });
    server.down = 'offline';
    const away = await tab();
    expect(away.sync).toMatchObject({ enabled: true, status: 'offline' });
    expect(server.syncs).toEqual([ANA.id]);
    vi.stubGlobal('navigator', { locks: navigator.locks, onLine: true });
    server.down = '';
    online();
    await vi.waitFor(() => expect(away.sync.status).toBe('synced'));
    expect(server.syncs).toEqual([ANA.id, ANA.id]);
  });

  it('refreshes cloud usage on a clean poll and restores only this account’s measurement offline', async () => {
    const limitBytes = 5 * 1024 ** 3;
    const low = limitBytes * 0.8;
    const critical = limitBytes * 0.95;
    let used = String(low - 1);
    const { fetch } = server;
    server.fetch = async (url, init) => {
      const answer = await fetch(url, init);
      if (url === '/api/sync/head' && answer.ok && server.session === ANA) {
        answer.headers.set('X-Glean-Used-Bytes', used);
        answer.headers.set('X-Glean-Limit-Bytes', String(limitBytes));
      }
      return answer;
    };

    const here = await tab();
    await signIn(here);
    await vi.waitFor(() => expect(here.sync.status).toBe('synced'));
    expect(here.sync.usage).toEqual({ usedBytes: low - 1, limitBytes, warning: null });
    for (const [bytes, warning] of [[low, 'low'], [critical - 1, 'low'], [critical, 'critical']] as const) {
      used = String(bytes);
      await here.sync.now();
      expect(here.sync.usage).toEqual({ usedBytes: bytes, limitBytes, warning });
    }
    vi.stubGlobal('navigator', { locks: navigator.locks, onLine: false });
    server.down = 'offline';
    here.sync.stop();
    const away = await tab();
    expect(away.sync.status).toBe('offline');
    expect(away.sync.usage).toEqual({ usedBytes: critical, limitBytes, warning: 'critical' });
    expect(here.sync.usage).toBeNull();

    server.down = '';
    vi.stubGlobal('navigator', { locks: navigator.locks, onLine: true });
    used = '0';
    await away.sync.now();
    expect(away.sync.usage).toEqual({ usedBytes: 0, limitBytes, warning: null });
    used = 'bad header';
    await away.sync.now();
    expect(away.sync.status).toBe('synced');
    expect(away.sync.usage).toBeNull();
    used = String(critical);
    await away.sync.now();
    expect(away.sync.usage?.warning).toBe('critical');
    const other = await leave(away);
    await signIn(other, BEN);
    await vi.waitFor(() => expect(other.sync.status).toBe('synced'));
    expect(other.sync.usage).toBeNull(); // An older Worker without usage headers.
  });

  it('honors a pause across tabs and sign-ins without disabling another account', async () => {
    const one = await tab();
    await signIn(one);
    const two = await tab();
    expect(two.sync.enabled).toBe(true);
    await one.sync.pause();
    await vi.waitFor(() => expect(two.sync.enabled).toBe(false));
    const requests = server.syncs.length;
    await two.sync.now();
    expect(server.syncs).toHaveLength(requests);
    const ben = await leave(one);
    await signIn(ben, BEN);
    await vi.waitFor(() => expect(ben.sync.status).toBe('synced'));
    expect(server.syncs.at(-1)).toBe(BEN.id);
    const again = await leave(ben);
    await signIn(again);
    expect(again.sync.enabled).toBe(false);
    await again.sync.now();
    expect(server.syncs.at(-1)).toBe(BEN.id);
    await again.sync.enable();
    await vi.waitFor(() => expect(again.sync.status).toBe('synced'));
    expect(server.syncs.at(-1)).toBe(ANA.id);
  });

  it('honors a pause even if this tab missed the broadcast', async () => {
    const here = await tab();
    await signIn(here);
    await vi.waitFor(() => expect(here.sync.status).toBe('synced'));
    await here.db.commit([{ store: 'meta', put: { id: 'cloud-enabled', value: false } }]);
    expect(here.sync.enabled).toBe(true);
    await here.sync.now();
    expect(here.sync.enabled).toBe(false);
    expect(server.syncs).toEqual([ANA.id]);
  });

  it('never auto-enables a local library created before the default changed', async () => {
    const here = await tab();
    const store = new here.db.Store(here.db.libraryOf(ANA.id));
    await store.commit([
      { store: 'languages', put: { id: 'lang', name: 'Private', sample: false, createdAt: 1, updatedAt: 1 } },
      { store: 'meta', remove: 'cloud-enabled' },
    ]);
    await store.close();
    await signIn(here);
    expect(here.sync.enabled).toBe(false);
    expect(here.library.language('lang')?.name).toBe('Private');
    await here.sync.now();
    expect(server.syncs).toEqual([]);
    expect(await here.db.readOne('meta', 'cloud-enabled')).toBeUndefined();
  });
});

describe('signing out', () => {
  it('locks at once without a connection, and the server hears first when there is one', async () => {
    const here = await tab();
    await signIn(here);
    await here.library.createLanguage('Test language');
    server.down = 'offline';
    const out = await leave(here);
    expect(out.account).toMatchObject({ place: 'out', closed: 'out' });
    expect((await out.device.read()).leaving).toEqual([ANA.id]);
    await expect(out.account.send(BEN.email)).rejects.toMatchObject({ problem: 'unreachable' });
    expect(server.asked.at(-1)).toBe('logout ana'); // nothing else was asked before that got through

    server.down = '';
    server.asked = [];
    await out.account.send(BEN.email);
    await out.account.enter('123456');
    expect(server.asked).toEqual(['logout ana', 'code', 'verify']);
    expect(server.session).toEqual(BEN);
    expect(out.library.languages).toEqual([]);
    expect((await out.device.read()).leaving).toEqual([]);
  });

  it('tells the server once the connection is back, even with a question from before still in the air', async () => {
    const here = await tab();
    await signIn(here);
    server.down = 'offline';
    const out = await leave(here);
    // Not quite connected yet: it asks, and nothing comes back.
    server.down = '';
    server.stuck = true;
    server.asked = [];
    online();
    await quiet();
    expect(server.asked).toEqual(['logout ana']);
    server.stuck = false;
    online();
    await quiet();
    expect(server.asked).toEqual(['logout ana', 'logout ana', 'session']);
    expect(server.session).toBeNull();
    expect((await out.device.read()).leaving).toEqual([]);
    expect(out.account.place).toBe('out');
  });

  it('keeps each account’s library apart: one, the other, and the first again', async () => {
    const ana = await tab();
    await signIn(ana);
    await ana.library.createLesson({ language: 'Test language', title: 'Of Ana', level: 'words' });
    ana.prefs.set({ rate: 0.5 });
    const ben = await leave(ana);
    await signIn(ben, BEN);
    expect(ben.library.lessons).toEqual([]);
    expect(ben.prefs.current.rate).toBe(1);
    await ben.library.createLesson({ language: 'Test language', title: 'Of Ben', level: 'words' });
    expect(() => ben.db.choose(`glean-${ANA.id}`)).toThrow('already open');
    const again = await leave(ben);
    await signIn(again);
    expect(again.library.lessons.map((lesson) => lesson.title)).toEqual(['Of Ana']);
    expect(again.prefs.current.rate).toBe(0.5);
  });

  it('waits for what was being typed', async () => {
    const here = await tab();
    await signIn(here);
    const lesson = await here.library.createLesson({ language: 'Test language', title: 'Kitchen', level: 'words' });
    const cup = await here.library.addItem(lesson, { cue: 'Cup' });
    await here.account.signOut();
    void here.library.updateItem(cup, () => ({ expression: 'kikombe' }));
    const again = await reload(here);
    await signIn(again);
    expect(again.library.item(cup)?.expression).toBe('kikombe');
  });

  it('reaches every tab, but not a slow answer from before it', async () => {
    const one = await tab();
    await signIn(one);
    const two = await tab();
    expect(two.account.place).toBe('in');

    let answer = () => {};
    server.held.session = new Promise((resolve) => (answer = resolve));
    const asked = two.account.check(); // on its way, and it will say she's signed in
    await quiet();
    await one.account.signOut();
    await quiet();
    expect(two.account.closing).toBe('out');
    answer();
    await asked;
    expect(await two.device.read()).toMatchObject({ account: null, leaving: [ANA.id] });
  });

  it('is heard by the server before anyone else signs in, however slow that is', async () => {
    const here = await tab();
    await signIn(here);
    await here.library.createLanguage('Of Ana');
    let answer = () => {};
    server.held.logout = new Promise((resolve) => (answer = resolve));
    server.asked = [];
    const out = await leave(here);
    expect(server.asked).toEqual(['logout ana']);
    server.held.logout = undefined;
    await signIn(out, BEN); // doesn't wait for that answer, and isn't let in before there is one
    expect(server.asked).toEqual(['logout ana', 'logout ana', 'code', 'verify']);
    answer();
    online();
    await quiet();
    expect(server.asked.slice(4)).toEqual(['session']);
    expect(server.session).toEqual(BEN);
    expect(out.account).toMatchObject({ place: 'in', email: BEN.email, closing: null });
    expect(out.library.languages).toEqual([]);
    expect(await out.device.read()).toMatchObject({ account: BEN.id, leaving: [] });
  });

  it('leaves a tab that’s still busy writing in the library it had open, and no other', async () => {
    const one = await tab();
    await signIn(one);
    const lesson = await one.library.createLesson({ language: 'Test language', title: 'Of Ana', level: 'words' });
    const busy = await tab();
    const next = await leave(one);
    await signIn(next, BEN);
    await quiet();
    expect(busy.account.closing).toBe('other');
    await vi.waitFor(() => expect(next.sync.status).toBe('synced'));
    const before = await contents(`glean-${BEN.id}`);
    server.held.session = Promise.resolve();
    await busy.account.check(); // the server says who is in now, which changes nothing here
    const cup = await busy.library.addItem(lesson, { cue: 'Cup' });
    await busy.library.addClip(cup, new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mp4' }), 'recorded', 1);
    busy.prefs.set({ rate: 0.5 });
    await busy.prefs.save();
    await quiet();
    expect(await contents(`glean-${BEN.id}`)).toBe(before);
    expect(next.library.lessons).toEqual([]);
    expect(next.prefs.current.rate).toBe(1);

    const after = await reload(busy);
    expect(after.account.place).toBe('in');
    expect(after.db.libraryName()).toBe(`glean-${BEN.id}`);
    expect(after.library.lessons).toEqual([]);
    const again = await leave(after);
    await signIn(again);
    expect(again.library.clipsOf(cup)).toHaveLength(1);
    expect(again.prefs.current.rate).toBe(0.5);
  });

  it('opens in every tab that was waiting when someone signs in', async () => {
    const one = await tab();
    const two = await tab();
    expect(two.account.place).toBe('out');
    await signIn(one);
    await quiet();
    expect(two.account.place).toBe('in');
    server.session = BEN; // someone else has since signed in with this browser
    await two.account.check();
    await quiet();
    expect([one.account.closing, two.account.closing]).toEqual(['other', 'other']);
  });
});

describe('work from before accounts', () => {
  const found = (account: { earlier: Before | null }) => ({ ...account.earlier, at: undefined });

  it('is asked about once someone is signed in, and opens in place for whoever takes it on', async () => {
    const { lesson } = await earlier();
    const before = await contents('glean');
    const here = await tab();
    expect(here.account).toMatchObject({ place: 'out', seen: 'earlier', earlier: null });
    await signIn(here);
    expect(here.account.place).toBe('asking');
    expect(found(here.account)).toEqual({ lessons: 1, recordings: 1 });
    expect(await contents('glean')).toBe(before);
    await here.account.take();
    expect(here.account.place).toBe('in');
    expect(here.library.lesson(lesson)?.title).toBe('Kitchen');
    expect(here.sync.enabled).toBe(false);
    expect(await contents('glean')).toBe(before);
    expect(await names()).toEqual(['glean', 'glean-device']);

    // It's hers now. Nobody else is asked, or sees it.
    const next = await leave(here);
    await signIn(next, BEN);
    expect(next.account.place).toBe('in');
    expect(next.library.lessons).toEqual([]);
    expect(await next.account.unclaimed()).toBeNull();
    const again = await leave(next);
    await signIn(again);
    expect(again.library.lessons).toHaveLength(1);
  });

  it('is left as it was for as long as nobody wants it, and joins what they have made since', async () => {
    const { lesson, cup } = await earlier();
    const before = await contents('glean');
    const here = await tab();
    await signIn(here);
    await here.account.decline();
    expect(here.library.lessons).toEqual([]);
    const own = await here.library.createLesson({ language: 'TEST language', title: 'Market', level: 'words' });
    const item = await here.library.addItem(own, { cue: 'Fish' });
    await here.library.addClip(item, new Blob([new Uint8Array([4, 5, 6])], { type: 'audio/mp4' }), 'recorded', 1);
    await here.library.createLesson({ language: 'Another', title: 'Greetings', level: 'words' });
    here.prefs.set({ rate: 0.75, saved: 5 });
    await here.prefs.save();
    const other = await tab();
    expect(other.account.place).toBe('in'); // not asked twice
    expect(await contents('glean')).toBe(before);

    // Another tab with the same library is still busy. What it adds by then comes along later.
    expect(found({ earlier: await here.account.unclaimed() })).toEqual({ lessons: 1, recordings: 1 });
    await here.account.take();
    await quiet();
    expect([here.account.closing, other.account.closing]).toEqual(['moved', 'moved']);
    const first = await reload(here);
    expect(first.library.lessons).toHaveLength(3);
    expect(await names()).toContain(`glean-${ANA.id}`);
    await other.library.updateItem(item, () => ({ expression: 'samaki' }));
    const after = await reload(other);
    expect(await names()).toEqual(['glean', 'glean-device']);
    expect(after.library.item(item)?.expression).toBe('samaki');
    expect(after.library.lessons.map((entry) => entry.title).toSorted()).toEqual(['Greetings', 'Kitchen', 'Market']);
    expect(after.library.languages.map((language) => language.name).toSorted()).toEqual(['Another', 'Test language']); // one, not two
    expect(after.library.lesson(own)?.languageId).toBe(after.library.lesson(lesson)?.languageId);
    expect(after.library.clipsOf(cup)).toHaveLength(1);
    expect(after.library.clipsOf(item)).toHaveLength(1);
    expect(after.prefs.current).toMatchObject({ rate: 0.75, saved: 0, language: after.library.lesson(lesson)!.languageId });
  });

  it('is only ever one account’s, even if two say yes', async () => {
    await earlier();
    const here = await tab();
    await signIn(here);
    const { change } = here.device;
    await change((device) => void (device.first = BEN.id));
    await here.account.take();
    expect(here.library.lessons).toEqual([]);
    expect((await here.device.read()).first).toBe(BEN.id);
  });

  it('is nothing to ask about when it’s only the sample', async () => {
    vi.resetModules();
    const { choose } = await import('../../src/lib/db');
    const { library } = await import('../../src/lib/library.svelte');
    const { before } = await import('../../src/lib/before');
    expect(await before()).toBeNull();
    expect(await names()).toEqual([]); // looking didn't make one
    choose('glean');
    await library.load();
    const id = await library.openSample();
    const first = library.itemsOf(id)[0]!;
    await library.answer(first.id, true);
    expect(await before()).toBeNull();
    await library.updateItem(first.id, () => ({ flagged: true }));
    expect(await before()).toMatchObject({ lessons: 0, recordings: 0 });
  });
});

describe('what was made in the meantime, once earlier work is taken on', () => {
  const OWN = `glean-${ANA.id}`;
  const sound = (...bytes: number[]) => new Blob([new Uint8Array(bytes)], { type: 'audio/mp4' });
  const titles = ({ library }: Tab) => library.lessons.map((lesson) => lesson.title).toSorted();
  const languages = ({ library }: Tab) => library.languages.map((language) => language.name).toSorted();

  /** Someone who left the earlier work for later. */
  async function apart() {
    const here = await tab();
    await signIn(here);
    await here.account.decline();
    expect(here.account.place).toBe('in');
    return here;
  }
  async function market({ library }: Tab, language = 'Test language') {
    const lesson = await library.createLesson({ language, title: 'Market', level: 'words' });
    const fish = await library.addItem(lesson, { cue: 'Fish', image: new Blob([new Uint8Array([6, 6])], { type: 'image/jpeg' }) });
    await library.addClip(fish, sound(4, 5, 6), 'recorded', 1);
    return { lesson, fish };
  }
  /** Says yes after all, from Settings. */
  async function take(here: Tab) {
    await here.account.take();
    await quiet();
    expect(here.account.closing).toBe('moved');
  }
  /** What a crash leaves of a recording: copies of what was said so far, and a note of where it was going. */
  async function cutOff(library: string, id: string, target: { lessonId: string; itemId: string }, at: number, parts: number[][], row = `recording-draft:${id}`) {
    const { find } = await import('../../src/lib/db');
    const store = (await find(library))!;
    await store.commit([
      ...parts.map((part, n) => ({ store: 'blobs' as const, put: { id: `draft-${id}-${n}`, type: 'audio/mp4', data: new Uint8Array(part).buffer } })),
      { store: 'meta', put: { id: row, value: JSON.stringify({ ...target, id, type: 'audio/mp4', parts: parts.length, seconds: 5 * parts.length, at }) } },
    ]);
    await store.close();
  }
  /** Keeps whatever is offered back. Gives what each one was for, and its bytes. */
  async function keepAll({ recorder, library, db }: Tab) {
    const kept: [string | null, number[]][] = [];
    await recorder.recover();
    while (recorder.rescued && kept.length < 9) {
      const { itemId } = recorder.rescued;
      const id = await recorder.keepRescued();
      const { media } = library.clips.find((clip) => clip.id === id)!;
      kept.push([itemId, [...new Uint8Array((await db.readOne('blobs', media.kind === 'blob' ? media.id : ''))!.data)]]);
    }
    return kept;
  }

  it('comes along down to a language without lessons', async () => {
    const { lesson } = await earlier();
    const here = await apart();
    const started = await here.library.createLanguage('Another');
    const known = await here.library.createLanguage('TEST language'); // the earlier lessons are in this one
    const apartFrom = await here.library.createLanguage('A third');
    await here.library.renameLanguage(apartFrom, 'Another'); // two, for whoever named them so
    await take(here);
    const after = await reload(here);
    expect(languages(after)).toEqual(['Another', 'Another', 'Test language']);
    expect([started, apartFrom, known].map((id) => !!after.library.language(id))).toEqual([true, true, false]);
    expect(after.library.lesson(lesson)?.title).toBe('Kitchen');
    expect(after.notice.note?.message).toBe('Your earlier lessons are in your library now.');
    expect(await names()).toEqual(['glean', 'glean-device']);
  });

  it('keeps both versions when a restored lesson was edited independently before claiming', async () => {
    const { lesson, cup, library } = await earlier();
    const { createBackup } = await import('../../src/lib/backup');
    await library.updateLesson(lesson, () => ({ table: [cup] }));
    const file = await createBackup(library);
    const here = await apart();
    const { restoreBackup } = await import('../../src/lib/backup');
    await restoreBackup(here.library, new Uint8Array(await file.arrayBuffer()));
    await here.library.updateItem(cup, () => ({ expression: 'second spelling' }));
    await here.library.check(cup, true);
    await here.library.addClip(cup, sound(4, 5), 'recorded', 1);
    await cutOff(OWN, 'cut', { lessonId: lesson, itemId: cup }, 1000, [[7, 7]]);
    // An even later edit on the other side must not discard the checked word or its picture.
    await library.updateItem(cup, () => ({ expression: 'first spelling' }));
    await library.setPicture(cup, new Blob([new Uint8Array([3])], { type: 'image/jpeg' }));
    const other = await tab();
    await take(here);
    const first = await reload(here);
    const copy = first.library.items.find((item) => item.expression === 'second spelling');
    expect(copy?.checked?.text).toBe('second spelling');
    expect(copy!.id).not.toBe(cup);
    expect(first.library.item(cup)?.expression).toBe('first spelling');
    expect(first.library.lesson(copy!.lessonId)?.table).toEqual([copy!.id]);
    expect(first.library.clipsOf(copy!.id)).toHaveLength(2);
    const after = await reload(other);
    expect(after.library.items).toHaveLength(2);
    expect(await keepAll(after)).toEqual([[copy!.id, [7, 7]]]);
    expect(await names()).toEqual(['glean', 'glean-device']);
    const backup = await import('../../src/lib/backup');
    const exported = await backup.readBackup(new Uint8Array(await (await backup.createBackup(after.library)).arrayBuffer()));
    const pictures = [...exported.media.values()].filter((file) => file.type === 'image/jpeg');
    expect(pictures.map((file) => [...file.data].join()).toSorted()).toEqual(['3', '9,8,7']);
  });

  it('retains the sync ancestor when claiming earlier work, without opting that work in', async () => {
    await earlier();
    const here = await apart();
    await market(here);
    await here.db.commit([
      { store: 'meta', put: { id: 'cloud-device', value: 'device-a' } },
      { store: 'meta', put: { id: 'cloud-base', value: 'old revision' } },
      { store: 'meta', put: { id: 'cloud-enabled', value: true } },
    ]);
    await take(here);
    const after = await reload(here);
    expect(after.sync.enabled).toBe(false);
    expect(await after.db.current().metadata('cloud-')).toEqual([
      { id: 'cloud-base', value: 'old revision' }, { id: 'cloud-device', value: 'device-a' },
    ]);
    expect(after.library.lessons).toHaveLength(2);
  });

  it('does not combine distinct languages when a name is ambiguous in the two libraries', async () => {
    await earlier();
    const here = await apart();
    const marketId = (await market(here, 'Test language')).lesson;
    const id = await here.library.createLanguage('Another');
    await here.library.renameLanguage(id, 'Test language');
    await take(here);
    const after = await reload(here);
    expect(after.library.languages).toHaveLength(3);
    expect(after.library.lesson(marketId)?.languageId).toBe(here.library.lesson(marketId)?.languageId);
    expect(after.library.language(id)?.name).toBe('Test language');
  });

  it('keeps both sides of a changed transcript or routine linked, without copying a practiced lesson', async () => {
    const { library, cup, lesson } = await earlier();
    const story = await library.createLesson({ language: 'Test language', title: 'A visit', level: 'stories' });
    const telling = await library.addTelling(story, sound(1, 2, 4), 'recorded', 3);
    await library.updateItem(telling, () => ({
      lines: [{ id: 'line', at: 1, checkedAt: null, text: 'a word', marks: [{ id: 'mark', from: 2, to: 6 }] }],
    }));
    const word = await library.keepWord(telling, 'line', 'mark');
    const routine = await library.createLesson({ language: 'Test language', title: 'Cooking', level: 'routines' });
    const step = await library.addItem(routine, { cue: 'Wait' });
    await library.updateLesson(routine, () => ({ passes: [{ id: 'again', name: 'Again' }] }));
    const repeat = await library.addItem(routine, { stepId: step, passId: 'again', expression: 'Wait here' });
    const { createBackup } = await import('../../src/lib/backup');
    const file = await createBackup(library);
    const here = await apart();
    const { restoreBackup } = await import('../../src/lib/backup');
    await restoreBackup(here.library, new Uint8Array(await file.arrayBuffer()));
    await here.library.answer(cup, true);
    await here.library.updateItem(word, () => ({ note: 'Ask about this' }));
    await here.library.updateItem(repeat, () => ({ expression: 'Wait there' }));
    await take(here);
    const after = await reload(here);
    expect(after.library.lessons).toHaveLength(5);
    expect(after.library.itemsOf(lesson)).toHaveLength(1);
    const kept = after.library.items.find((item) => item.note === 'Ask about this')!;
    expect(kept.origin!.itemId).not.toBe(telling);
    const voice = after.library.item(kept.origin!.itemId)!;
    expect(voice.lines![0]!.marks[0]!.itemId).toBe(kept.id);
    expect(after.library.mainClip(voice)?.itemId).toBe(voice.id);
    const variant = after.library.items.find((item) => item.expression === 'Wait there')!;
    expect(variant.stepId).not.toBe(step);
    expect(after.library.told(after.library.item(variant.stepId)!, 'again')).toEqual(variant);
    const backup = await import('../../src/lib/backup');
    await backup.readBackup(new Uint8Array(await (await backup.createBackup(after.library)).arrayBuffer()));
  });

  it('retains the source when a recording part cannot be read and finishes after a retry', async () => {
    await earlier();
    const here = await apart();
    const { lesson, fish } = await market(here);
    await cutOff(OWN, 'cut', { lessonId: lesson, itemId: fish }, 1000, [[1, 2], [3, 4]]);
    const store = (await here.db.find(OWN))!;
    const part = (await store.one('blobs', 'draft-cut-1'))!;
    await store.commit([{ store: 'blobs', remove: part.id }]);
    await store.close();
    await take(here);
    const first = await reload(here);
    expect(await names()).toContain(OWN);
    expect(await keepAll(first)).toEqual([]);
    expect(first.notice.note?.message).toContain('couldn’t be added');
    await store.commit([{ store: 'blobs', put: part }]);
    await store.close();
    const after = await tab();
    expect(await keepAll(after)).toEqual([[fish, [1, 2, 3, 4]]]);
    expect(await names()).toEqual(['glean', 'glean-device']);
  });

  it('keeps every recording that was cut off, when both have some', async () => {
    const { lesson, cup } = await earlier();
    const here = await apart();
    const own = await market(here);
    const target = { lessonId: own.lesson, itemId: own.fish };
    await cutOff('glean', 'first', { lessonId: lesson, itemId: cup }, 2000, [[1], [2, 2]], 'recording-draft'); // where there was only room for one
    await cutOff(OWN, 'second', target, 3000, [[7, 7], [8]]);
    await cutOff(OWN, 'third', target, 1000, [[9]]);
    await take(here);
    const after = await reload(here);
    expect(await keepAll(after)).toEqual([[own.fish, [9]], [cup, [1, 2, 2]], [own.fish, [7, 7, 8]]]); // the oldest first
    expect(after.recorder.rescued).toBeNull();
    expect((await after.db.readAll('meta')).filter(({ id }) => id.startsWith('recording-draft'))).toEqual([]);
    expect((await after.db.readAll('blobs')).filter(({ id }) => id.startsWith('draft-'))).toEqual([]);
    expect(await names()).toEqual(['glean', 'glean-device']);
  });

  it('misses nothing another tab writes before it closes', async () => {
    await earlier();
    const here = await apart();
    const { lesson } = await market(here);
    const other = await tab();
    await take(here);
    meanwhile.clearing = async () => {
      await other.library.addItem(lesson, { cue: 'Bread' });
      await other.library.createLanguage('Another');
      await close(other);
    };
    const after = await reload(here);
    expect(meanwhile.clearing).toBeUndefined();
    expect(after.library.itemsOf(lesson).map((item) => item.cue)).toEqual(['Fish', 'Bread']);
    expect(languages(after)).toEqual(['Another', 'Test language']);
    expect(await names()).toEqual(['glean', 'glean-device']);
  });

  it('is brought once: what’s deleted or changed after that stays so', async () => {
    await earlier();
    const here = await apart();
    const { lesson } = await market(here, 'Another');
    here.prefs.set({ rate: 0.75 });
    await here.prefs.save();
    const other = await tab(); // and it stays open for a while
    await take(here);
    const first = await reload(here);
    expect(titles(first)).toEqual(['Kitchen', 'Market']);
    expect(first.prefs.current.rate).toBe(0.75);
    expect(await names()).toContain(OWN);
    await first.library.deleteLanguage(first.library.lesson(lesson)!.languageId);
    first.prefs.set({ rate: 1.25 });
    await first.prefs.save();

    // Only what's new in the other one comes across when it closes at last.
    const numbers = await other.library.createLesson({ language: 'Another', title: 'Numbers', level: 'words' });
    const after = await reload(other);
    expect(titles(after)).toEqual(['Kitchen', 'Numbers']);
    expect(after.library.language(after.library.lesson(numbers)!.languageId)?.name).toBe('Another');
    expect(after.prefs.current.rate).toBe(1.25);
    expect(await names()).toEqual(['glean', 'glean-device']);
  });

  it('is all there, and still where it was, in a browser that can’t tell which tabs are open', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    await earlier();
    const here = await apart();
    const { lesson, fish } = await market(here);
    await here.library.createLanguage('Another');
    await cutOff(OWN, 'cut', { lessonId: lesson, itemId: fish }, 1000, [[7, 7]]);
    here.prefs.set({ rate: 0.75 });
    await here.prefs.save();
    await take(here);
    const after = await reload(here);
    expect(titles(after)).toEqual(['Kitchen', 'Market']);
    expect(languages(after)).toEqual(['Another', 'Test language']);
    expect(after.prefs.current.rate).toBe(0.75);
    expect(await keepAll(after)).toEqual([[fish, [7, 7]]]);
    expect(await names()).toContain(OWN);
    await after.library.deleteLesson(lesson);
    const again = await tab();
    expect(titles(again)).toEqual(['Kitchen']);
    expect(await keepAll(again)).toEqual([]);
    expect(await contents(OWN)).toContain('Market');
  });

  it('waits where it was when it can’t be added, says so, and comes along the next time', async () => {
    await earlier();
    const here = await apart();
    // The first in line is the one that won't fit.
    const [lesson = '', ...others] = (await Promise.all(['Family', 'Greetings', 'Numbers', 'Weather'].map((title) => here.library.createLesson({ language: 'Another', title, level: 'words' })))).toSorted();
    const fish = await here.library.addItem(lesson, { cue: 'Fish' });
    await here.library.addClip(fish, sound(4, 5, 6), 'recorded', 1);
    const all = titles(here);
    await cutOff(OWN, 'cut', { lessonId: lesson, itemId: fish }, 1000, [[7, 7]]);
    await take(here);

    const { put } = IDBObjectStore.prototype;
    const failing = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value: { id: string }, key?: IDBValidKey) {
      if (this.transaction.db.name === 'glean' && value.id === lesson) throw new DOMException('', 'QuotaExceededError');
      return put.call(this, value, key);
    });
    const first = await reload(here);
    expect(first.account.place).toBe('in');
    expect(first.library.lesson(lesson)).toBeUndefined();
    expect(first.library.lessons).toHaveLength(4); // one doesn't hold up the rest
    expect(first.notice.note?.message).toMatch(/^This device is out of space, so some of your work couldn’t be added yet\./);
    expect(await keepAll(first)).toEqual([]); // it waits for its lesson
    expect(await names()).toContain(OWN);
    await first.library.deleteLesson(others[0]!);
    const gone = here.library.lesson(others[0]!)!.title;

    failing.mockRestore();
    const next = await tab();
    expect(titles(next)).toEqual([...all.filter((title) => title !== gone), 'Kitchen'].toSorted());
    expect(next.library.clipsOf(fish)).toHaveLength(1);
    expect(await keepAll(next)).toEqual([[fish, [7, 7]]]);
    expect(next.notice.note).toBeNull();
    expect(await names()).toEqual(['glean', 'glean-device']);
  });

  it('is the same for having been cut off halfway', async () => {
    const { lesson } = await earlier();
    const here = await apart();
    const own = await market(here);
    await here.library.addPhoto(own.lesson, new Blob([new Uint8Array([3])], { type: 'image/jpeg' }));
    const other = await tab(); // keeps it from being cleared
    await take(here);
    // Everything gets there, but the tab is gone before it's noted.
    const { put } = IDBObjectStore.prototype;
    const failing = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value: { id: string }, key?: IDBValidKey) {
      if (this.transaction.db.name === OWN && this.name === 'meta') throw new DOMException('', 'AbortError');
      return put.call(this, value, key);
    });
    const first = await reload(here);
    failing.mockRestore();
    expect(titles(first)).toEqual(['Kitchen', 'Market']);
    const before = JSON.parse(await contents('glean')) as unknown[][];
    const after = await reload(other);
    expect((JSON.parse(await contents('glean')) as unknown[][]).slice(0, 5)).toEqual(before.slice(0, 5));
    expect(after.library.lesson(own.lesson)?.photos).toHaveLength(1);
    expect(after.library.lesson(lesson)?.title).toBe('Kitchen');
    expect(await names()).toEqual(['glean', 'glean-device']);
  });

  it('keeps two languages of the same name apart, even if only one of them got there at first', async () => {
    await earlier();
    const here = await apart();
    const [one = '', two = ''] = [await here.library.createLanguage('One'), await here.library.createLanguage('Two')].toSorted();
    for (const id of [one, two]) await here.library.renameLanguage(id, 'Another');
    const { lesson } = await market(here, 'Test language'); // the only name that both libraries have
    await take(here);
    const { put } = IDBObjectStore.prototype;
    const failing = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value: { id: string }, key?: IDBValidKey) {
      if (this.transaction.db.name === 'glean' && value.id === two) throw new DOMException('', 'AbortError');
      return put.call(this, value, key);
    });
    const first = await reload(here);
    failing.mockRestore();
    expect(languages(first)).toEqual(['Another', 'Test language']);
    const after = await tab();
    expect(languages(after)).toEqual(['Another', 'Another', 'Test language']);
    expect(after.library.languages.map(({ id }) => id)).toEqual(expect.arrayContaining([one, two]));
    expect(after.library.language(after.library.lesson(lesson)!.languageId)?.name).toBe('Test language');
    expect(await names()).toEqual(['glean', 'glean-device']);
  });

  it('comes along once when two tabs open again together', async () => {
    await earlier();
    const here = await apart();
    const { fish } = await market(here);
    await cutOff(OWN, 'cut', { lessonId: here.library.item(fish)!.lessonId, itemId: fish }, 1000, [[7, 7]]);
    here.prefs.set({ rate: 0.75 });
    await here.prefs.save();
    const other = await tab();
    await take(here);
    await Promise.all([close(here), close(other)]);
    const [one, two] = [await load(here.stored), await load(other.stored)];
    await start(one, two);
    for (const each of [one, two]) {
      expect(each.account.place).toBe('in');
      expect(titles(each)).toEqual(['Kitchen', 'Market']);
      expect(each.library.clipsOf(fish)).toHaveLength(1);
      expect(each.prefs.current.rate).toBe(0.75);
      expect(each.notice.note?.message ?? '').not.toContain('couldn’t');
    }
    expect((await one.db.readAll('blobs')).map(({ data }) => [...new Uint8Array(data)].join()).toSorted()).toEqual(['1,2,3', '4,5,6', '6,6', '7,7', '9,8,7']);
    expect(await names()).toEqual(['glean', 'glean-device']);
  });

  it('is never opened on its own by a tab that was just opening', async () => {
    const { lesson } = await earlier();
    const here = await apart();
    await market(here);
    meanwhile.opening = () => here.account.take();
    const late = await tab();
    expect(late.db.libraryName()).toBe('glean');
    expect(late.library.lesson(lesson)?.title).toBe('Kitchen');
    expect(late.account.closing).toBeNull();
    const after = await reload(here);
    expect(titles(after)).toEqual(['Kitchen', 'Market']);
    expect(await names()).toEqual(['glean', 'glean-device']);
  });
});
