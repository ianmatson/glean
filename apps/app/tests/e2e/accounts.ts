import { randomUUID } from 'node:crypto';
import type { BrowserContext, Route } from '@playwright/test';

export interface Person {
  id: string;
  email: string;
}
/** Nobody real. No mail is sent, and mail to `example.org` wouldn't arrive anywhere. */
export const ANA: Person = { id: '6b1f0a52-3c7d-4e2b-9a40-0d5e8c1f2a31', email: 'ana@example.org' };
export const BEN: Person = { id: 'c2d94e10-8f35-4b6a-b1c7-5e0a7d3f9b24', email: 'ben@example.org' };

/** What one account may keep. */
export const LIMIT = 5 * 1024 ** 3;

/** Where someone's library is kept in the browser. */
export const storeOf = ({ id }: Person) => `glean-${id}`;

/** What the server keeps for one account. */
class Kept {
  revision = 0;
  parts: string[] = [];
  /** The last thing each device wrote. */
  receipts = new Map<string, string>();
  blocks = new Map<string, Buffer>();
}

/**
 * Where libraries sync to, by the rules of `apps/api`. A new one syncs without being asked, so every test has this.
 * Two browsers can share it. What they do to each other's edits is tried on the real thing, in `sync-worker.mjs`.
 */
export class Cloud {
  /** What it was asked for, in order. */
  asked: string[] = [];
  /** The status it answers with instead, while there's something wrong. */
  refuses = 0;
  /** How much of the account's space is taken, if it isn't what was really sent. */
  used: number | undefined;
  /** Set, it keeps the next revision waiting until then. */
  until: Promise<void> | undefined;
  #kept = new Map<string, Kept>();

  of({ id }: Person) {
    if (!this.#kept.has(id)) this.#kept.set(id, new Kept());
    return this.#kept.get(id)!;
  }

  async answer(route: Route, person: Person | null) {
    const request = route.request();
    const headers = request.headers();
    const [what, hash = ''] = new URL(request.url()).pathname.split('/').slice(3);
    this.asked.push(what!);
    const say = (status: number, json: object) => route.fulfill({ status, json, headers: { 'Cache-Control': 'no-store' } });
    if (this.refuses) return say(this.refuses, { error: 'refused' });
    if (!person) return say(401, { error: 'signed_out' });
    if (headers['x-glean-account'] !== person.id) return say(403, { error: 'forbidden' });
    const kept = this.of(person);
    const device = headers['x-glean-device'] ?? '';
    // As `apps/api` sends them, beside the answer rather than in it.
    const tell = (json: object) => {
      const used = this.used ?? [...kept.blocks.values()].reduce((sum, { length }) => sum + length, 0);
      return route.fulfill({ json, headers: { 'Cache-Control': 'no-store', 'X-Glean-Used-Bytes': String(used), 'X-Glean-Limit-Bytes': String(LIMIT) } });
    };
    if (what === 'head') return tell( { revision: kept.revision, parts: kept.parts, receipt: kept.receipts.get(device) ?? null });
    if (what === 'blocks' && request.method() === 'GET') {
      const body = kept.blocks.get(hash);
      return body ? route.fulfill({ body, contentType: 'application/octet-stream' }) : say(404, { error: 'not_found' });
    }
    if (what === 'blocks') {
      kept.blocks.set(hash, request.postDataBuffer() ?? Buffer.alloc(0));
      return route.fulfill({ status: 204 });
    }
    const { hashes, revision, write, parts } = request.postDataJSON() as { hashes: string[]; revision: number; write: string; parts: string[] };
    if (what === 'missing') return say(200, { missing: hashes.filter((other) => !kept.blocks.has(other)) });
    await this.until;
    if (revision !== kept.revision) return say(409, { error: 'conflict' });
    kept.parts = parts;
    kept.receipts.set(device, write);
    return tell({ revision: ++kept.revision });
  }
}

/**
 * The account server, as one browser sees it. It answers at the network and by
 * the rules of `apps/api`, so the app has no way in that a person wouldn't.
 */
export class Accounts {
  /** What the server was asked, in order. */
  asked: string[] = [];
  /** The codes it sent, the newest last. */
  inbox: { email: string; code: string }[] = [];
  /** Seconds before another code can be sent to the same address. */
  cooldown = 60;
  /** Too many were sent already. Seconds until there can be another. */
  full = 0;
  /** It's there, but can't do its work. */
  down = false;
  #offline = false;
  #next = new Map<string, number>();
  #tries = 0;

  /** `person` is whoever this browser's cookie belongs to. */
  private constructor(public person: Person | null, readonly cloud: Cloud) {}

  static async in(context: BrowserContext, person: Person | null = ANA, cloud = new Cloud()) {
    const accounts = new Accounts(person, cloud);
    const { setOffline } = context;
    context.setOffline = async (offline) => {
      accounts.#offline = offline; // Chrome asks a route even without a connection
      await setOffline.call(context, offline);
    };
    // Someone may close a tab before the answer is there.
    await context.route('**/api/auth/*', (route) => accounts.#answer(route).catch(() => {}));
    await context.route('**/api/sync/**', (route) => accounts.#sync(route).catch(() => {}));
    return accounts;
  }

  #sync(route: Route) {
    if (this.#offline) return route.abort('internetdisconnected');
    if (this.down) return route.fulfill({ status: 503, json: { error: 'unavailable' } });
    return this.cloud.answer(route, this.person);
  }

  async #answer(route: Route) {
    if (this.#offline) return route.abort('internetdisconnected');
    const request = route.request();
    const what = new URL(request.url()).pathname.split('/').at(-1)!;
    const { email: typed = '', code = '', accountId = '' } = (request.postDataJSON() ?? {}) as Partial<Record<string, string>>;
    const email = typed.trim().toLowerCase();
    this.asked.push([what, accountId || email].filter(Boolean).join(' '));
    const say = (status: number, json: object) => route.fulfill({ status, json, headers: { 'Cache-Control': 'no-store' } });

    if (request.method() !== (what === 'session' ? 'GET' : 'POST')) return say(404, { error: 'not_found' });
    if (what !== 'session' && request.headers()['content-type'] !== 'application/json') return say(415, { error: 'invalid_request' });
    if (this.down) return say(503, { error: 'unavailable' });

    if (what === 'session') return say(200, { account: this.person });
    if (what === 'logout') {
      if (this.person?.id === accountId) this.person = null;
      return say(200, { account: null });
    }
    if (what === 'code') {
      if (!/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email)) return say(400, { error: 'invalid_email' });
      const wait = Math.max((this.#next.get(email) ?? 0) - Date.now(), this.full * 1000);
      if (wait > 0) return say(429, { error: 'rate_limited', retryAfter: Math.ceil(wait / 1000) });
      this.#next.set(email, Date.now() + this.cooldown * 1000);
      this.#tries = 5;
      this.inbox.push({ email, code: String((48_213 + this.inbox.length * 541_913) % 1_000_000).padStart(6, '0') });
      return say(200, { sent: true, retryAfter: this.cooldown });
    }
    // Only the newest code works, once, for the address it went to.
    const newest = this.inbox.at(-1);
    if (this.#tries-- <= 0 || newest?.email !== email || newest.code !== code) return say(400, { error: 'invalid_code' });
    this.#tries = 0;
    this.person = [ANA, BEN].find((person) => person.email === email) ?? { id: randomUUID(), email };
    return say(200, { account: this.person });
  }
}
