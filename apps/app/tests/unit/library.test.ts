import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';

// Each test gets fresh modules and a fresh database, like a new device.
async function device() {
  globalThis.indexedDB = new IDBFactory();
  const { vi } = await import('vitest');
  vi.resetModules();
  const { Library } = await import('../../src/lib/library.svelte');
  const backup = await import('../../src/lib/backup');
  const db = await import('../../src/lib/db');
  const library = new Library();
  await library.load();
  return { library, Library, ...backup, ...db };
}
type Device = Awaited<ReturnType<typeof device>>;

const sound = (bytes = [1, 2, 3]) => new Blob([new Uint8Array(bytes)], { type: 'audio/mp4' });
const picture = () => new Blob([new Uint8Array([9, 8, 7])], { type: 'image/jpeg' });
const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

async function lessonWith({ library }: Device) {
  const lesson = await library.createLesson({ language: 'Test language', title: 'Kitchen', level: 'words' });
  const cup = await library.addItem(lesson, { cue: 'Cup', image: picture(), onTable: true });
  const pot = await library.addItem(lesson, { cue: 'Pot', image: picture() });
  await library.addClip(cup, sound(), 'recorded', 1.5);
  return { lesson, cup, pot };
}

let here: Device;
beforeEach(async () => { here = await device(); });

describe('library', () => {
  it('starts with the sample lesson, once', async () => {
    expect(here.library.itemsOf('sample-animals').map((item) => item.expression)).toEqual(['kucing', 'anjing', 'burung', 'ayam', 'sapi', 'kambing']);
    await here.library.deleteLesson('sample-animals');
    const again = new here.Library();
    await again.load();
    expect(again.lessons).toEqual([]);
    expect(again.languages).toEqual([]);
  });

  it('keeps lessons, pictures and sound bytes across a reload', async () => {
    const { lesson, cup } = await lessonWith(here);
    const again = new here.Library();
    await again.load();
    expect(again.lesson(lesson)).toMatchObject({ title: 'Kitchen', table: [cup] });
    const clip = again.clipsOf(cup)[0]!;
    expect(clip).toMatchObject({ source: 'recorded', seconds: 1.5 });
    const stored = await here.readOne('blobs', clip.media.kind === 'blob' ? clip.media.id : '');
    expect(new Uint8Array(stored!.data)).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('applies overlapping edits to the same item without losing one', async () => {
    const { cup } = await lessonWith(here);
    await Promise.all([
      here.library.updateItem(cup, () => ({ flagged: true })),
      here.library.answer(cup, true),
      here.library.answer(cup, true),
      here.library.updateItem(cup, () => ({ expression: 'x' })),
    ]);
    expect(here.library.items.find((item) => item.id === cup)).toMatchObject({ flagged: true, right: 2, expression: 'x' });
  });

  it('deletes everything a lesson owned and nothing else', async () => {
    const { lesson } = await lessonWith(here);
    expect(await here.readAll('blobs')).toHaveLength(3);
    await here.library.deleteLesson(lesson);
    expect(await here.readAll('blobs')).toEqual([]);
    expect(here.library.itemsOf('sample-animals')).toHaveLength(6);
  });

  it('falls back to an older take when the chosen one is deleted', async () => {
    const { cup } = await lessonWith(here);
    await here.library.addClip(cup, sound([4]), 'imported', null);
    const item = () => here.library.items.find((entry) => entry.id === cup)!;
    const chosen = here.library.mainClip(item())!;
    expect(chosen.source).toBe('imported');
    await here.library.deleteClip(chosen.id);
    expect(item().mainClipId).toBeNull();
    expect(here.library.mainClip(item())!.source).toBe('recorded');
  });

  it('moves items past their neighbours and stops at the ends', async () => {
    const { lesson, cup, pot } = await lessonWith(here);
    await here.library.moveItem(cup, 1);
    await here.library.moveItem(cup, 1);
    expect(here.library.itemsOf(lesson).map((item) => item.id)).toEqual([pot, cup]);
  });

  it('writes nothing when part of a change fails', async () => {
    const before = here.library.languages.length;
    const bad = { store: 'items', put: { nope: () => {} } } as never;
    await expect(here.library.write(() => [{ store: 'languages', put: { id: 'x', name: 'x', sample: false, createdAt: 1, updatedAt: 1 } }, bad])).rejects.toThrow();
    expect(here.library.languages).toHaveLength(before);
    expect(await here.readOne('languages', 'x')).toBeUndefined();
  });
});

describe('backup', () => {
  /** Unpacks a real backup, damages it, and packs it again. */
  async function altered(change: (body: any, files: Record<string, Uint8Array>) => void, level: 0 | 9 = 0) {
    await lessonWith(here);
    const files = unzipSync(await bytesOf(await here.createBackup(here.library)));
    const body = JSON.parse(strFromU8(files['library.json']!));
    change(body, files);
    files['library.json'] = strToU8(JSON.stringify(body));
    return zipSync(files as Zippable, { level });
  }

  it('moves a library to another device intact, and restoring twice is harmless', async () => {
    const { lesson, cup } = await lessonWith(here);
    const file = await bytesOf(await here.createBackup(here.library));
    const there = await device();
    expect(await there.restoreBackup(there.library, file)).toMatchObject({ added: 2 });
    expect(there.library.lesson(lesson)!.table).toEqual([cup]);
    const { media } = there.library.clipsOf(cup)[0]!;
    expect(new Uint8Array((await there.readOne('blobs', media.kind === 'blob' ? media.id : ''))!.data)).toEqual(new Uint8Array([1, 2, 3]));
    expect(await there.restoreBackup(there.library, file)).toEqual({ added: 0, updated: 0, copied: 0 });
    expect(await there.readAll('blobs')).toHaveLength(3);
  });

  it('keeps edits made after the backup', async () => {
    const { cup } = await lessonWith(here);
    const file = await bytesOf(await here.createBackup(here.library));
    await new Promise((resolve) => setTimeout(resolve, 5));
    await here.library.updateItem(cup, () => ({ expression: 'newer' }));
    await here.restoreBackup(here.library, file);
    expect(here.library.items.find((item) => item.id === cup)!.expression).toBe('newer');
  });

  it('can hold one lesson only', async () => {
    const { lesson } = await lessonWith(here);
    const { lessons, languages } = await here.readBackup(await bytesOf(await here.createBackup(here.library, lesson)));
    expect(lessons.map((entry) => entry.id)).toEqual([lesson]);
    expect(languages.map((entry) => entry.name)).toEqual(['Test language']);
  });

  const own = (body: any) => body.items.find((item: any) => item.image.kind === 'blob');
  const damage: [string, (body: any, files: Record<string, Uint8Array>) => void][] = [
    ['a missing media file', (body, files) => { delete files[`media/${body.media[0].id}`]; }],
    ['media bytes that changed', (body, files) => { files[`media/${body.media[0].id}`]![0]! ^= 1; }],
    ['media that is not listed', (body) => { body.media.shift(); }],
    ['an item without its lesson', (body) => { body.items[0].lessonId = 'gone'; }],
    ['a clip without its item', (body) => { body.clips[0].itemId = 'gone'; }],
    ['a lesson without its language', (body) => { body.lessons[0].languageId = 'gone'; }],
    ['a chosen take that is not there', (body) => { body.items[0].mainClipId = 'gone'; }],
    ['a chosen take that belongs to another item', (body) => { body.items[0].mainClipId = body.clips.find((clip: any) => clip.itemId !== body.items[0].id).id; }],
    ['a table with a missing item', (body) => { body.lessons[0].table.push('gone'); }],
    ['a table with a repeated item', (body) => { const lesson = body.lessons.find((entry: any) => entry.table.length); lesson.table.push(lesson.table[0]); }],
    ['repeated items', (body) => { body.items.push(body.items[0]); }],
    ['repeated clips', (body) => { body.clips.push(body.clips[0]); }],
    ['repeated media entries', (body) => { body.media.push(body.media[0]); }],
    ['one picture used by two items', (body) => { const two = body.items.filter((item: any) => item.image.kind === 'blob'); two[0].image = two[1].image; }],
    ['a picture pointing outside Glean', (body) => { own(body).image = { kind: 'asset', path: 'https://example.com/a.jpg' }; }],
    ['a picture that is a web page', (body) => { body.media.find((entry: any) => entry.id === own(body).image.id).type = 'text/html'; }],
    ['a wrong field type', (body) => { body.items[0].cue = 7; }],
  ];
  it.each(damage)('refuses %s and changes nothing', async (_name, change) => {
    const file = await altered(change);
    const there = await device();
    await expect(there.restoreBackup(there.library, file)).rejects.toThrow(/damaged/);
    expect(there.library.lessons).toHaveLength(1);
    expect(await there.readAll('blobs')).toEqual([]);
  });

  it('refuses the same file name twice in the zip', async () => {
    // Two equal-length names, then one is renamed in place to match the other.
    const file = zipSync({ 'library.json': strToU8('{}'), 'media/aa': new Uint8Array(4), 'media/ab': new Uint8Array(4) }, { level: 0 });
    const from = strToU8('media/ab');
    for (let i = 0; i < file.length - 8; i++) if (from.every((byte, j) => file[i + j] === byte)) file[i + 7] = 'a'.charCodeAt(0);
    await expect(here.readBackup(file)).rejects.toThrow(/repeated file/);
  });

  it('refuses a small file that would expand enormously, before expanding it', async () => {
    const file = zipSync({ 'library.json': strToU8('{}'), 'media/a': new Uint8Array(80 * 1024 * 1024) }, { level: 9 });
    expect(file.length).toBeLessThan(200_000);
    await expect(here.readBackup(file)).rejects.toThrow(/too large/);
  });

  it('refuses an oversized library list', async () => {
    const file = zipSync({ 'library.json': new Uint8Array(here.LIMITS.library + 1) }, { level: 9 });
    await expect(here.readBackup(file)).rejects.toThrow(/too large/);
  });

  it('does not expand past a falsely small declared size', async () => {
    const file = zipSync({ 'library.json': strToU8('{}'), 'media/a': new Uint8Array(60 * 1024 * 1024) }, { level: 9 });
    const view = new DataView(file.buffer);
    for (let i = 0; i < file.length - 46; i++) if (view.getUint32(i, true) === 0x02014b50 && file[i + 46] === 'm'.charCodeAt(0)) view.setUint32(i + 24, 10, true);
    await expect(here.readBackup(file)).rejects.toThrow();
  });

  it('catches a damaged recording inside an otherwise good zip', async () => {
    await here.library.addClip('sample-item-cat', sound(Array.from({ length: 64 }, (_, i) => 200 - i)), 'recorded', 1);
    const file = await bytesOf(await here.createBackup(here.library));
    const at = file.findIndex((_, i) => file[i] === 200 && file[i + 1] === 199 && file[i + 2] === 198);
    expect(at).toBeGreaterThan(0);
    file[at + 10]! ^= 0xff;
    await expect(here.readBackup(file)).rejects.toThrow(/has changed/);
  });

  it('can always reopen what it makes, at the largest text the app accepts', async () => {
    const lesson = await here.library.createLesson({ language: 'ꞌŋ'.repeat(50), title: '\u0301x'.repeat(50), level: 'stories' });
    const id = await here.library.addItem(lesson, { cue: 'ɓ'.repeat(200), expression: 'ɗ'.repeat(500) });
    await here.library.updateItem(id, () => ({ note: '😀\n'.repeat(2500) }));
    const { soundType } = await import('../../src/lib/files');
    for (const file of [{ name: 'a.m4a', type: '' }, { name: 'b.ogg', type: 'application/ogg' }, { name: 'c.mov', type: 'video/quicktime' }, { name: 'd', type: 'Audio/WebM; codecs=opus' }]) {
      await here.library.addClip(id, new Blob([new Uint8Array([1])], { type: soundType(file) }), 'imported', null);
    }
    const { items, clips } = await here.readBackup(await bytesOf(await here.createBackup(here.library, lesson)));
    expect(items[0]!.note).toHaveLength(7500);
    expect(clips.map((clip) => clip.itemId)).toEqual([id, id, id, id]);
  });

  it('will not make a backup it could not reopen', async () => {
    await here.library.addClip('sample-item-cat', new Blob([new Uint8Array([1])], { type: 'text/html' }), 'imported', null);
    await expect(here.createBackup(here.library)).rejects.toThrow(/nothing was saved/);
  });

  it('brings edits to the sample lesson onto a newer device', async () => {
    await here.library.updateItem('sample-item-cat', () => ({ flagged: true }));
    const file = await bytesOf(await here.createBackup(here.library));
    const there = await device();
    await there.restoreBackup(there.library, file);
    expect(there.library.items.find((item) => item.id === 'sample-item-cat')!.flagged).toBe(true);
  });

  describe('when an id already holds something different', () => {
    const blobOf = async (at: Device, ref: { kind: string; id?: string } | null) => [...new Uint8Array((await at.readOne('blobs', ref!.id!))!.data)];

    it('keeps both pictures, with their own recordings, and stays stable', async () => {
      const { lesson, cup } = await lessonWith(here);
      const old = await bytesOf(await here.createBackup(here.library));
      const there = await device();
      await there.restoreBackup(there.library, old);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await there.library.setPicture(cup, new Blob([new Uint8Array([5, 5])], { type: 'image/jpeg' }));
      const theirs = await bytesOf(await there.createBackup(there.library));

      const again = await device();
      await again.restoreBackup(again.library, old);
      const mine = again.library.items.find((item) => item.id === cup)!;
      expect(await again.restoreBackup(again.library, theirs)).toEqual({ added: 0, updated: 0, copied: 1 });
      expect(again.library.items.find((item) => item.id === cup)).toEqual(mine);
      expect(await blobOf(again, mine.image as never)).toEqual([9, 8, 7]);
      const copy = again.library.itemsOf(lesson).find((item) => item.id.startsWith(`${cup}-`))!;
      expect(await blobOf(again, copy.image as never)).toEqual([5, 5]);
      expect(await blobOf(again, again.library.mainClip(copy)!.media as never)).toEqual([1, 2, 3]);

      const blobs = (await again.readAll('blobs')).length;
      expect(await again.restoreBackup(again.library, theirs)).toEqual({ added: 0, updated: 0, copied: 0 });
      expect(await again.readAll('blobs')).toHaveLength(blobs);
      // And the merged library still backs up.
      await again.readBackup(await bytesOf(await again.createBackup(again.library)));
      // Merged items may share an order; moving must still work.
      const [first] = again.library.itemsOf(lesson);
      await again.library.moveItem(first!.id, 1);
      expect(again.library.itemsOf(lesson)[1]!.id).toBe(first!.id);
    });

    it('keeps a picture changed here since the backup', async () => {
      const { cup } = await lessonWith(here);
      const old = await bytesOf(await here.createBackup(here.library));
      await new Promise((resolve) => setTimeout(resolve, 5));
      await here.library.setPicture(cup, new Blob([new Uint8Array([5, 5])], { type: 'image/jpeg' }));
      expect(await here.restoreBackup(here.library, old)).toEqual({ added: 0, updated: 0, copied: 0 });
      expect(await blobOf(here, here.library.items.find((item) => item.id === cup)!.image as never)).toEqual([5, 5]);
    });

    it('keeps both recordings, once each', async () => {
      const { cup } = await lessonWith(here);
      const old = await bytesOf(await here.createBackup(here.library));
      const clip = here.library.clipsOf(cup)[0]!;
      const { media } = clip;
      if (media.kind !== 'blob') throw new Error('expected stored media');
      await here.library.write(() => [{ store: 'blobs', put: { id: media.id, type: 'audio/mp4', data: new Uint8Array([7]).buffer } }]);
      await here.restoreBackup(here.library, old);
      await here.restoreBackup(here.library, old);
      const sounds = await Promise.all(here.library.clipsOf(cup).map((entry) => blobOf(here, entry.media as never)));
      expect(sounds.toSorted((a, b) => a.length - b.length)).toEqual([[7], [1, 2, 3]]);
    });
  });

  it('accepts a backup someone unzipped and compressed again', async () => {
    const file = await altered(() => {}, 9);
    const there = await device();
    expect(await there.restoreBackup(there.library, file)).toMatchObject({ added: 2 });
  });

  it('explains files that are not backups, and ones from a newer version', async () => {
    await expect(here.readBackup(strToU8('hello'))).rejects.toThrow(/isn’t a Glean backup/);
    await expect(here.readBackup(zipSync({ 'other.txt': strToU8('x') }))).rejects.toThrow(/isn’t a Glean backup/);
    const newer = await altered((body) => { body.version = 2; });
    await expect(here.readBackup(newer)).rejects.toThrow(/newer version/);
  });
});
