import { IDBFactory } from 'fake-indexeddb';
import { afterEach, expect, it, vi } from 'vitest';
import type { ImmersePlan } from '../../src/lib/immerse';

const base = { createdAt: 1, updatedAt: 1 };
const picture = new Blob(['photo'], { type: 'image/jpeg' });
const sound = new Blob(['sound'], { type: 'audio/mp4' });
const plan = (): ImmersePlan => ({
  existingLanguage: false,
  languages: [{ ...base, id: 'lang', name: 'Example', sample: false }],
  lessons: [{ ...base, id: 'lesson', languageId: 'lang', level: 'words', title: 'Drinks', table: [], sample: false }],
  items: [{ ...base, id: 'item', lessonId: 'lesson', order: 0, cue: 'Tea', expression: '', note: '', flagged: false,
    image: { kind: 'blob', id: 'photo' }, mainClipId: 'clip', right: 0, missed: 0 }],
  clips: [{ ...base, id: 'clip', itemId: 'item', media: { kind: 'blob', id: 'audio' }, source: 'imported', seconds: null }],
  media: [
    { id: 'photo', itemId: 'item', read: async () => picture },
    { id: 'audio', itemId: 'item', read: async () => sound },
  ],
});

async function device() {
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('BroadcastChannel', undefined);
  const { choose, current, libraryOf } = await import('../../src/lib/db');
  const { change } = await import('../../src/lib/device');
  const { Library } = await import('../../src/lib/library.svelte');
  const { saveImmerse } = await import('../../src/lib/immerse-save');
  await change(d => { d.account = 'one'; });
  choose(libraryOf('one'));
  const library = new Library();
  await library.load();
  return { store: current(), save: saveImmerse.bind(null, library, 'one') };
}

afterEach(() => vi.unstubAllGlobals());

it('lets the same ZIP retry immediately while a cancelled import is rolling back without Web Locks', async () => {
  vi.stubGlobal('navigator', {});
  const { store, save } = await device();
  const controller = new AbortController();
  let retry: Promise<number> | undefined;
  const first = save(plan(), controller.signal, done => {
    if (done !== 1) return;
    controller.abort();
    retry = save(plan());
  });
  await expect(first).rejects.toMatchObject({ name: 'AbortError' });
  await expect(retry).resolves.toBe(1);
  expect(await store.keys('meta', 'incoming:')).toEqual([]);
  expect((await store.rows()).lessons).toHaveLength(1);
  expect((await store.one('blobs', 'photo'))?.data).toEqual(await picture.arrayBuffer());
  expect((await store.one('blobs', 'audio'))?.data).toEqual(await sound.arrayBuffer());
});
