import { IDBFactory } from 'fake-indexeddb';
import { strToU8, zipSync } from 'fflate';
import { afterEach, expect, it, vi } from 'vitest';

function archive(first = 'one') {
  const card = 'unknown/Level 1/Plan 01/01 - Kitchen/01 - Cup/';
  return new Blob([zipSync({
    [card + '01.wav']: strToU8(first),
    [card + '02.wav']: strToU8('two'),
  }) as Uint8Array<ArrayBuffer>]);
}

async function device(db = new IDBFactory()) {
  vi.resetModules();
  vi.stubGlobal('indexedDB', db);
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('navigator', {});
  const { choose, current, libraryOf } = await import('../../src/lib/db');
  const { change } = await import('../../src/lib/device');
  const { Library } = await import('../../src/lib/library.svelte');
  const { importImmerse, inspectImmerse } = await import('../../src/lib/immerse');
  const { pendingImport } = await import('../../src/lib/immerse-recovery');
  await change(d => { d.account = 'one'; });
  choose(libraryOf('one'));
  const library = new Library();
  await library.load();
  const preview = await inspectImmerse(archive());
  const save = (signal?: AbortSignal, progress?: (done: number) => void, id?: string) =>
    importImmerse(library, 'one', preview, { newLanguage: 'Test' }, [preview.lessons[0]!.id], signal, progress, id);
  return { store: current(), preview, save, pendingImport, inspectImmerse };
}

afterEach(() => vi.unstubAllGlobals());

it('lets the same ZIP retry immediately while a cancelled import is rolling back without Web Locks', async () => {
  const { store, save } = await device();
  const controller = new AbortController();
  let retry: ReturnType<typeof save> | undefined;
  const first = save(controller.signal, done => {
    if (done !== 1) return;
    controller.abort();
    retry = save();
  });
  await expect(first).rejects.toMatchObject({ name: 'AbortError' });
  await expect(retry).resolves.toMatchObject({ added: 1 });
  expect((await store.rows()).lessons).toHaveLength(1);
  expect(await store.keys('blobs', '')).toHaveLength(2);
});

it('after a reload reuses only the original ZIP’s staged bytes and publishes the lesson exactly once', async () => {
  const db = new IDBFactory();
  const first = await device(db);
  // Leave the old page suspended forever in its second read. It never gets
  // a catch/finally callback, just like a killed browser process.
  let reading!: () => void;
  const waiting = new Promise<void>(resolve => { reading = resolve; });
  first.preview.lessons[0]!.cards[0]!.takes[1]!.audio!.read = () => {
    reading();
    return new Promise(() => {});
  };
  void first.save();
  await waiting;
  const next = await device(db);
  expect((await next.store.rows()).lessons).toHaveLength(0);
  const pending = await next.pendingImport();
  expect(pending).toMatchObject({ done: 1, total: 2, bytes: 3 });
  const original = next.preview.archive;
  next.preview.archive = (await next.inspectImmerse(archive('bad'))).archive;
  await expect(next.save(undefined, undefined, pending!.id)).rejects.toMatchObject({ name: 'InvalidStateError' });
  next.preview.archive = original;
  next.preview.lessons[0]!.cards[0]!.takes[0]!.audio!.read = async () => { throw new Error('Re-read saved audio'); };
  await next.save(undefined, undefined, pending!.id);
  expect(await next.pendingImport()).toBeNull();
  const { clips, lessons } = await next.store.rows();
  expect(lessons).toHaveLength(1);
  expect(clips).toHaveLength(2);
  expect((await next.store.all('blobs')).map(f => new TextDecoder().decode(f.data)).sort()).toEqual(['one', 'two']);
});
