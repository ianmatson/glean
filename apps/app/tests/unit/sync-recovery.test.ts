import { createHash } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Changed, Store } from '../../src/lib/db';
import { synchronize } from '../../src/lib/sync-engine';
import type { CloudUsage } from '../../src/lib/cloud-usage';
import type { Item } from '../../src/lib/types';

const ACCOUNT = '83f28926-3abf-48da-a3f1-1fee8e432dc6';
const BLOCK = 4 * 1024 * 1024;
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const sound = new Uint8Array([4, 7, 3, 1, 8]);
const stamp = { createdAt: 1, updatedAt: 1 };

async function seed(store: Store, bytes = sound) {
  await store.commit([
    { store: 'languages', put: { ...stamp, id: 'lang', name: 'Test', sample: false } },
    { store: 'lessons', put: { ...stamp, id: 'lesson', languageId: 'lang', level: 'words', title: 'Kitchen', table: ['cup'], sample: false } },
    { store: 'items', put: {
      ...stamp, id: 'cup', lessonId: 'lesson', order: 0, cue: 'Cup', expression: 'A', note: '', flagged: false,
      checked: { text: 'A', at: 1 }, image: null, mainClipId: 'take', right: 0, missed: 0,
    } },
    { store: 'clips', put: { ...stamp, id: 'take', itemId: 'cup', media: { kind: 'blob', id: 'voice' }, source: 'recorded', seconds: 1 } },
    { store: 'blobs', put: { id: 'voice', type: 'audio/mp4', data: bytes.buffer } },
  ]);
}

async function edit(store: Store, patch: Partial<Item>) {
  const item = (await store.one('items', 'cup'))!;
  await store.commit([{ store: 'items', put: { ...item, ...patch, updatedAt: item.updatedAt + 1 } }]);
}

/** Keep the protocol real. Only the network and server storage are simulated. */
class Cloud {
  revision = 0;
  parts: string[] = [];
  blocks = new Map<string, ArrayBuffer>();
  receipts = new Map<string, string>();
  uploads: string[] = [];
  downloads: string[] = [];
  forbidden = false;
  dropReply = false;
  fail = '';
  corrupt = '';
  beforeRead?: () => Promise<void>;
  beforeCommit?: () => Promise<void>;

  fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(typeof input === 'string' ? new URL(input, 'https://app.glean.ianm.app') : input, init);
    const route = new URL(request.url).pathname.slice('/api/sync/'.length);
    const device = request.headers.get('X-Glean-Device')!;
    if (this.forbidden || request.headers.get('X-Glean-Account') !== ACCOUNT) return new Response(null, { status: 403 });

    if (route === 'head' && device) {
      return Response.json({ revision: this.revision, parts: this.parts, receipt: this.receipts.get(device) ?? null });
    }
    if (route === 'missing') {
      const { hashes } = await request.json() as { hashes: string[] };
      return Response.json({ missing: hashes.filter(hash => !this.blocks.has(hash)) });
    }
    if (route.startsWith('blocks/')) {
      const hash = route.slice('blocks/'.length);
      if (hash === this.fail) throw new TypeError('Connection lost');
      if (request.method === 'PUT') {
        const bytes = await request.arrayBuffer();
        if (bytes.byteLength > BLOCK || digest(new Uint8Array(bytes)) !== hash) return new Response(null, { status: 400 });
        this.uploads.push(hash);
        this.blocks.set(hash, bytes);
        return new Response(null, { status: 204 });
      }
      this.downloads.push(hash);
      await this.beforeRead?.();
      const bytes = this.blocks.get(hash)?.slice(0);
      if (!bytes) return new Response(null, { status: 404 });
      if (hash === this.corrupt) new Uint8Array(bytes).fill(0);
      return new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } });
    }
    if (route === 'commit' && device) {
      const { revision, write, parts, media } = await request.json() as { revision: number; write: string; parts: string[]; media: string[] };
      const race = this.beforeCommit;
      this.beforeCommit = undefined;
      await race?.();
      if (revision !== this.revision || [...parts, ...media].some(hash => !this.blocks.has(hash))) {
        return new Response(null, { status: 409 });
      }
      this.parts = parts;
      this.receipts.set(device, write);
      this.revision++;
      if (this.dropReply) throw new TypeError('Connection lost after commit');
      return Response.json({ revision: this.revision });
    }
    return new Response(null, { status: 404 });
  };
}

const sync = (store: Store) => synchronize(store, ACCOUNT, new AbortController().signal, () => {});
let cloud: Cloud;
let phone: Store;
let laptop: Store;
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  phone = new Store('phone');
  laptop = new Store('laptop');
  cloud = new Cloud();
  vi.stubGlobal('fetch', cloud.fetch);
});
afterEach(() => vi.unstubAllGlobals());

describe('cloud sync recovery', () => {
  it('shows the more restrictive committed byte total and never counts unconfirmed uploads', async () => {
    const usedBytes = 1024;
    const limitBytes = 5 * 1024 ** 3;
    const seen: (CloudUsage | null)[] = [];
    const observe = (store: Store) => synchronize(store, ACCOUNT, new AbortController().signal,
      () => {}, undefined, undefined, async value => { seen.push(value); });
    // Duplicate audio counts once in physical storage but twice in the manifest.
    const data = new Uint8Array(8192);
    await seed(phone, data);
    await phone.commit([
      { store: 'clips', put: { ...stamp, id: 'second', itemId: 'cup', media: { kind: 'blob', id: 'copy' }, source: 'imported', seconds: 1 } },
      { store: 'blobs', put: { id: 'copy', type: 'audio/mp4', data: data.buffer } },
    ]);
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const response = await cloud.fetch(url, init);
      if (response.ok && ['/api/sync/head', '/api/sync/commit'].includes(url)) {
        response.headers.set('X-Glean-Used-Bytes', String(cloud.revision ? usedBytes + data.length : 0));
        response.headers.set('X-Glean-Limit-Bytes', String(limitBytes));
      }
      return response;
    });

    cloud.dropReply = true;
    await expect(observe(phone)).rejects.toThrow();
    expect(seen).toEqual([{ usedBytes: 0, limitBytes, warning: null }]);
    cloud.dropReply = false;
    const duplicated = { usedBytes: 2 * data.length, limitBytes, warning: null };
    await observe(phone);
    expect(seen.at(-1)).toEqual(duplicated);
    await observe(laptop);
    expect(seen.at(-1)).toEqual(duplicated);
    await observe(laptop);
    expect(seen.at(-1)).toEqual(duplicated);
    await laptop.commit([{ store: 'clips', remove: 'second' }, { store: 'blobs', remove: 'copy' }]);
    await observe(laptop);
    expect(seen.at(-1)).toEqual({ usedBytes: usedBytes + data.length, limitBytes, warning: null });
  });

  it('reuses completed audio blocks across restarts in both directions', async () => {
    const recording = new Uint8Array(BLOCK + sound.length).fill(23);
    recording.set(sound, BLOCK);
    await seed(phone, recording);
    cloud.fail = digest(sound);
    await expect(sync(phone)).rejects.toThrow();
    expect(cloud.revision).toBe(0);
    const first = digest(recording.subarray(0, BLOCK));
    expect(cloud.blocks.has(first)).toBe(true);

    await phone.close();
    phone = new Store('phone');
    await edit(phone, { note: 'Edited while offline' });
    cloud.fail = '';
    await sync(phone);
    expect(cloud.uploads.filter(hash => hash === first)).toHaveLength(1);

    cloud.fail = digest(sound);
    await expect(sync(laptop)).rejects.toThrow();
    expect(await laptop.all('lessons')).toEqual([]);
    await laptop.close();
    laptop = new Store('laptop');
    cloud.fail = '';
    await sync(laptop);
    expect(cloud.downloads.filter(hash => hash === first)).toHaveLength(1);
    expect(await laptop.rows()).toEqual(await phone.rows());
    const restored = (await laptop.one('blobs', 'voice'))!;
    expect(digest(new Uint8Array(restored.data))).toBe(digest(recording));
  });

  it.each(['fail', 'corrupt'] as const)('does not expose an incomplete download when media bytes %s', async fault => {
    await seed(phone);
    await sync(phone);
    await laptop.commit([{ store: 'languages', put: { id: 'other', name: 'Empty', sample: false, ...stamp } }]);
    const original = await laptop.rows();
    cloud[fault] = digest(sound);
    await expect(sync(laptop)).rejects.toThrow();
    expect(await laptop.rows()).toEqual(original);
    expect(cloud.revision).toBe(1);

    cloud[fault] = '';
    await sync(laptop);
    await sync(phone);
    expect(await laptop.rows()).toEqual(await phone.rows());
    expect((await laptop.all('languages')).map(row => row.id)).toEqual(['lang', 'other']);
    expect((await laptop.one('blobs', 'voice'))?.data).toEqual(sound.buffer);
  });

  it('stops on a changed account cookie without publishing or clearing offline edits', async () => {
    await seed(phone);
    await sync(phone);
    await edit(phone, { note: 'Private' });
    const original = await phone.rows();
    const uploaded = cloud.uploads.length;
    cloud.forbidden = true;
    await expect(sync(phone)).rejects.toMatchObject({ status: 403 });
    expect(cloud.uploads).toHaveLength(uploaded);
    expect(await phone.rows()).toEqual(original);
    cloud.forbidden = false;
    await sync(phone);
    await sync(laptop);
    expect(await laptop.rows()).toEqual(original);
  });

  it('leaves unfinished recordings on the original device and does not resend saved takes for a spelling edit', async () => {
    await seed(phone);
    const unfinished = new Uint8Array([12, 13, 14]);
    await phone.commit([
      { store: 'blobs', put: { id: 'draft-private-0', type: 'audio/mp4', data: unfinished.buffer } },
      { store: 'meta', put: { id: 'recording-draft:private', value: JSON.stringify({ id: 'private', parts: 1 }) } },
    ]);
    await sync(phone);
    await edit(phone, { expression: 'B', checked: null });
    await sync(phone);
    await sync(laptop);
    expect(cloud.uploads).not.toContain(digest(unfinished));
    expect(cloud.uploads.filter(hash => hash === digest(sound))).toHaveLength(1);
    expect((await phone.one('blobs', 'draft-private-0'))?.data).toEqual(unfinished.buffer);
    expect(await laptop.one('meta', 'recording-draft:private')).toBeUndefined();
    expect(await laptop.one('items', 'cup')).toMatchObject({ expression: 'B', checked: null });
  });

  it('never publishes a stale pending recording that was removed before reconnecting', async () => {
    await seed(phone);
    cloud.beforeCommit = async () => { throw new TypeError('Offline'); };
    await expect(sync(phone)).rejects.toThrow();
    expect(cloud.revision).toBe(0);
    await edit(phone, { mainClipId: null });
    await phone.commit([{ store: 'clips', remove: 'take' }, { store: 'blobs', remove: 'voice' }]);
    await sync(phone);
    expect(cloud.revision).toBe(1);
    await sync(laptop);
    expect(await laptop.all('clips')).toEqual([]);
    expect(await laptop.all('blobs')).toEqual([]);
  });

  it('reclaims staged conflict files when an edit interrupts more than one pull', async () => {
    await seed(phone);
    await sync(phone);
    await sync(laptop);
    await edit(phone, { note: 'First' });
    await edit(laptop, { note: 'Second' });
    await sync(phone);
    for (let n = 0; n < 4; n++) {
      await expect(synchronize(laptop, ACCOUNT, new AbortController().signal, () => {}, async () => { throw new Changed(); })).rejects.toThrow(Changed);
      expect((await laptop.all('blobs')).length).toBeLessThanOrEqual(2);
    }
    await sync(laptop);
    expect(await laptop.all('blobs')).toHaveLength(2);
    expect(await laptop.keys('meta', 'incoming:')).toEqual([]);
  });

  it('recovers a lost commit reply after a third device has already published, counting each practice answer once', async () => {
    await seed(phone);
    await sync(phone);
    await sync(laptop);
    await edit(phone, { right: 1 });
    cloud.dropReply = true;
    await expect(sync(phone)).rejects.toThrow();
    expect(cloud.revision).toBe(2);
    await phone.close();

    cloud.dropReply = false;
    const tablet = new Store('tablet');
    await sync(tablet);
    await edit(tablet, { right: 2 });
    await sync(tablet);
    await edit(laptop, { right: 1 });
    await sync(laptop);

    phone = new Store('phone');
    await edit(phone, { missed: 1 });
    await sync(phone);
    await sync(laptop);
    await sync(tablet);
    for (const device of [phone, laptop, tablet]) {
      expect(await device.all('items')).toMatchObject([{ right: 3, missed: 1, checked: { text: 'A', at: 1 } }]);
    }
  });

  it('syncs offline recall on two devices without changing the content timestamp or retrying forever', async () => {
    await seed(phone);
    await sync(phone);
    await sync(laptop);
    const cup = (await phone.one('items', 'cup'))!;
    const first = { id: 'one', at: 2, revision: '0123456789abcdef', direction: 'listen', grade: 'good',
      due: 86400002, stability: 1, difficulty: 3, state: 2 } as const;
    const second = { ...first, id: 'two', at: 3, direction: 'say' as const };
    await phone.commit([{ store: 'items', put: { ...cup, recall: [first] } }]);
    await laptop.commit([{ store: 'items', put: { ...cup, recall: [second] } }]);
    await sync(phone);
    await sync(laptop);
    const revision = cloud.revision;
    await sync(phone);
    await sync(laptop);
    for (const device of [phone, laptop]) {
      expect(await device.all('items')).toStrictEqual([{ ...cup, recall: [first, second] }]);
    }
    expect(cloud.revision).toBe(revision);
  });

  it('keeps dated practice when an older app syncs an edit without the optional history', async () => {
    await seed(phone);
    const attempt = { id: 'one', at: 2, revision: '0123456789abcdef', direction: 'listen', grade: 'good',
      due: 86400002, stability: 1, difficulty: 3, state: 2 } as const;
    await edit(phone, { recall: [attempt] });
    await sync(phone);
    await sync(laptop);
    await edit(laptop, { note: 'A new note', recall: undefined });
    await sync(laptop);
    await sync(phone);
    expect(await phone.one('items', 'cup')).toMatchObject({ recall: [attempt], note: 'A new note' });
    const revision = cloud.revision;
    await sync(laptop);
    await sync(phone);
    expect(cloud.revision).toBe(revision);
    expect(await laptop.rows()).toEqual(await phone.rows());
    await laptop.commit([{ store: 'items', remove: 'cup' }, { store: 'clips', remove: 'take' },
      { store: 'lessons', remove: 'lesson' }]);
    await sync(laptop);
    await sync(phone);
    expect(await phone.all('items')).toEqual([]);
  });

  it('preserves work entered during a pull, even if that pull must be retried', async () => {
    await seed(phone);
    await sync(phone);
    await sync(laptop);
    await edit(phone, { note: 'From phone' });
    await sync(phone);
    cloud.beforeRead = async () => {
      cloud.beforeRead = undefined;
      await edit(laptop, { flagged: true });
    };
    await expect(sync(laptop)).rejects.toBeInstanceOf(Changed);
    expect(await laptop.one('items', 'cup')).toMatchObject({ flagged: true });
    await sync(laptop);
    await sync(phone);
    expect(await phone.all('items')).toMatchObject([{ flagged: true, note: 'From phone' }]);
  });

  it('keeps both conflicting lessons and their separate recordings after an interrupted publication', async () => {
    await seed(phone);
    await sync(phone);
    await sync(laptop);
    await edit(phone, { note: 'First' });
    await edit(laptop, { note: 'Second' });
    await sync(phone);
    cloud.dropReply = true;
    await expect(sync(laptop)).rejects.toThrow();
    cloud.dropReply = false;
    await sync(laptop);
    await sync(phone);

    const rows = await phone.rows();
    expect(rows).toEqual(await laptop.rows());
    expect(rows.lessons).toHaveLength(2);
    expect(rows.items.map(item => item.note).sort()).toEqual(['First', 'Second']);
    const files = new Set<string>();
    for (const item of rows.items) {
      const ref = rows.clips.find(clip => clip.id === item.mainClipId && clip.itemId === item.id)?.media;
      if (ref?.kind !== 'blob') throw new Error('Missing take');
      files.add(ref.id);
      expect((await phone.one('blobs', ref.id))?.data).toEqual(sound.buffer);
      expect((await laptop.one('blobs', ref.id))?.data).toEqual(sound.buffer);
    }
    expect(files.size).toBe(2);
  });

  it('keeps different bytes from independent imports with colliding IDs and converges', async () => {
    await seed(phone);
    const other = new Uint8Array([87, 123]);
    await seed(laptop, other);
    await sync(phone);
    await sync(laptop);
    await sync(phone);
    await sync(laptop);
    const revision = cloud.revision;
    await sync(phone);
    expect(cloud.revision).toBe(revision);
    expect(await laptop.rows()).toEqual(await phone.rows());
    for (const device of [phone, laptop]) {
      expect(await device.all('lessons')).toHaveLength(2);
      const bytes = (await device.all('blobs')).map(blob => digest(new Uint8Array(blob.data)));
      expect(bytes.sort()).toEqual([digest(sound), digest(other)].sort());
    }
  });

  it('reconciles competing writes after a revision mismatch and propagates a later deletion', async () => {
    await seed(phone);
    await sync(phone);
    await sync(laptop);
    await edit(phone, { right: 1 });
    await edit(laptop, { right: 1 });
    cloud.beforeCommit = async () => { await sync(laptop); };
    await expect(sync(phone)).rejects.toMatchObject({ status: 409 });
    await sync(phone);
    await sync(laptop);
    expect(await laptop.all('items')).toMatchObject([{ right: 2 }]);

    await laptop.commit([
      { store: 'clips', remove: 'take' }, { store: 'items', remove: 'cup' },
      { store: 'lessons', remove: 'lesson' }, { store: 'blobs', remove: 'voice' },
    ]);
    await sync(laptop);
    await sync(phone);
    expect(await phone.rows()).toEqual(await laptop.rows());
    expect(await phone.all('languages')).toHaveLength(1);
  });
});
