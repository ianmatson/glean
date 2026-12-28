import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { expect, it } from 'vitest';
import { restoreBackup } from '../../src/lib/backup';
import { packLarge, type Entry } from '../../src/lib/large-backup';
import { sha256, type Rows } from '../../src/lib/library-format';
import { choose, current } from '../../src/lib/db';
import { Library } from '../../src/lib/library.svelte';

const base = { createdAt: 1, updatedAt: 2 };
const type = 'audio/mp4';
const rows = (ids: string[]): Rows => ({
  languages: [{ ...base, id: 'lang', name: 'Example', sample: false }],
  lessons: [{ ...base, id: 'lesson', languageId: 'lang', level: 'stories', sample: false, title: 'Story', table: [] }],
  items: [{ ...base, id: 'word', lessonId: 'lesson', order: 0, cue: '', expression: 'Example', note: '', image: null, flagged: false, mainClipId: null, right: 0, missed: 0 }],
  clips: ids.map(id => ({ ...base, id: 'clip-' + id, itemId: 'word', media: { kind: 'blob', id }, source: 'recorded', seconds: 5 })),
});

async function fixture() {
  const media: Entry[] = [];
  const files: Blob[] = [];
  for (const n of [1, 2]) {
    const data = new Uint8Array([n, n, n]);
    files.push(new Blob([data]));
    media.push({ id: 'sound-' + n, size: data.length, type, sha256: await sha256(data) });
  }
  return packLarge(rows(media.map(file => file.id)), media, files);
}

const damage = (file: Blob) => new Blob([file.slice(0, -1), new Uint8Array([255])]);

it('rolls back a corrupt recording and lets the complete backup restore on retry', async () => {
  globalThis.indexedDB = new IDBFactory();
  globalThis.IDBKeyRange = IDBKeyRange;
  choose('glean-backup-tests');
  await current().close();
  const library = new Library();
  await library.load();
  const file = await fixture();
  await expect(restoreBackup(library, damage(file))).rejects.toThrow(/has changed/);
  expect(await current().keys('meta', 'incoming:')).toEqual([]);
  expect(await current().all('blobs')).toEqual([]);
  expect(library.languages).toEqual([]);
  expect(await restoreBackup(library, file)).toMatchObject({ added: 1 });
});
