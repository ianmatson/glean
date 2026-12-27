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
  db.choose('glean');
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
const later = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('library', () => {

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
    await here.library.openSample();
    expect(await here.readAll('blobs')).toHaveLength(3);
    await here.library.deleteLesson(lesson);
    expect(here.library.items.some((item) => item.lessonId === lesson)).toBe(false);
    expect(await here.readAll('blobs')).toHaveLength(3); // still there to undo with
    await here.library.emptyTrash();
    expect(await here.readAll('blobs')).toEqual([]);
    expect((await here.readAll('meta')).filter((row) => row.id.startsWith('trash:'))).toEqual([]);
    expect(here.library.itemsOf('sample-animals')).toHaveLength(6);
    expect(here.library.languages.map((language) => language.name).toSorted()).toEqual(['Indonesian', 'Test language']);
  });

  it('brings back exactly what was deleted, until its files are gone', async () => {
    const { lesson, cup } = await lessonWith(here);
    const before = JSON.stringify([here.library.lesson(lesson), here.library.itemsOf(lesson), here.library.clipsOf(cup)]);
    for (const remove of [() => here.library.deleteLesson(lesson), () => here.library.deleteLanguage(here.library.lesson(lesson)!.languageId)]) {
      const undo = await remove();
      expect(here.library.lesson(lesson)).toBeUndefined();
      await undo();
      expect(JSON.stringify([here.library.lesson(lesson), here.library.itemsOf(lesson), here.library.clipsOf(cup)])).toBe(before);
    }
    const undo = await here.library.deleteItem(cup);
    expect(here.library.lesson(lesson)!.table).toEqual([]);
    await undo();
    expect(here.library.lesson(lesson)!.table).toEqual([cup]);
    await here.library.emptyTrash();
    expect(await here.readAll('blobs')).toHaveLength(3); // nothing that came back was thrown away
    const late = await here.library.deleteItem(cup);
    await here.library.emptyTrash(60_000);
    expect(await here.readAll('blobs')).toHaveLength(3);
    await here.library.emptyTrash();
    await expect(late()).rejects.toThrow(/can’t be brought back/);
    expect(await here.readAll('blobs')).toHaveLength(1);
  });

  it('protects a remotely edited lesson and its files from a stale undo and trash collection', async () => {
    const { lesson } = await lessonWith(here);
    const saved = await here.readRows();
    const undo = await here.library.deleteLesson(lesson);
    await here.library.applyCloud(() => here.commit([
      { store: 'lessons', put: { ...saved.lessons[0]!, title: 'Edited elsewhere' } },
      ...saved.items.map(put => ({ store: 'items' as const, put })),
      ...saved.clips.map(put => ({ store: 'clips' as const, put })),
    ]));
    await expect(undo()).rejects.toThrow(here.Changed);
    await here.library.emptyTrash();
    expect(here.library.lesson(lesson)?.title).toBe('Edited elsewhere');
    expect(await here.readAll('blobs')).toHaveLength(3);
  });

  it('cannot reinsert a stale item while a different tab applies a deletion', async () => {
    const { pot } = await lessonWith(here);
    await expect(here.library.write(async () => {
      const old = here.library.item(pot)!;
      await here.commit([{ store: 'items', remove: pot }]);
      return [{ store: 'items', put: { ...old, flagged: true } }];
    })).rejects.toThrow(here.Changed);
    await here.library.answer(pot, true);
    expect(await here.readOne('items', pot)).toBeUndefined();
  });

  it('checks exact wording only, and an edit takes the check back', async () => {
    const { cup } = await lessonWith(here);
    const { isChecked } = await import('../../src/lib/types');
    const item = () => here.library.item(cup)!;
    await here.library.check(cup, true);
    expect(isChecked(item())).toBe(false); // there was nothing written to check
    await here.library.updateItem(cup, () => ({ expression: 'kom' }));
    await here.library.check(cup, true);
    expect(isChecked(item())).toBe(true);
    await here.library.answer(cup, true);
    await here.library.updateItem(cup, () => ({ note: 'Heard at breakfast', flagged: true }));
    expect(isChecked(item())).toBe(true);
    await here.library.updateItem(cup, () => ({ expression: 'kombe' }));
    expect(isChecked(item())).toBe(false);
    await here.library.answer(cup, true);
    expect(isChecked(item())).toBe(false); // a right answer is not evidence
  });

  it('takes in a pasted list in order, after what is already there', async () => {
    const { lesson } = await lessonWith(here);
    await here.library.addList(lesson, [{ cue: 'Door', expression: 'mlango' }, { cue: '', expression: 'asante' }]);
    expect(here.library.itemsOf(lesson).map((item) => [item.cue, item.expression])).toEqual([['Cup', ''], ['Pot', ''], ['Door', 'mlango'], ['', 'asante']]);
  });

  it('puts cards in any order asked for', async () => {
    const { lesson, cup, pot } = await lessonWith(here);
    const [door] = await here.library.addList(lesson, [{ cue: 'Door', expression: '' }]);
    await here.library.reorder(lesson, [door!, pot]);
    expect(here.library.itemsOf(lesson).map((item) => item.id)).toEqual([door, pot, cup]);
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

  it('gives a photo of the setting back to its place', async () => {
    const { lesson } = await lessonWith(here);
    for (let n = 0; n < 3; n++) await here.library.addPhoto(lesson, picture());
    const photos = here.library.lesson(lesson)!.photos!;
    const undo = await here.library.removePhoto(lesson, 1);
    expect(here.library.lesson(lesson)!.photos).toEqual([photos[0], photos[2]]);
    await undo();
    expect(here.library.lesson(lesson)!.photos).toEqual(photos);
    const [, middle] = photos;
    expect(await here.readOne('blobs', middle!.kind === 'blob' ? middle!.id : '')).toBeDefined();
  });

  it('writes nothing when part of a change fails', async () => {
    const before = here.library.languages.length;
    const bad = { store: 'items', put: { nope: () => {} } } as never;
    await expect(here.library.write(() => [{ store: 'languages', put: { id: 'x', name: 'x', sample: false, createdAt: 1, updatedAt: 1 } }, bad])).rejects.toThrow();
    expect(here.library.languages).toHaveLength(before);
    expect(await here.readOne('languages', 'x')).toBeUndefined();
  });
});

describe('sample', () => {
  const words = (id: string) => here.library.itemsOf(id).map((item) => item.expression);

  it('only arrives when asked for, and is never added twice', async () => {
    expect(here.library.lessons).toEqual([]);
    expect(await here.library.openSample()).toBe('sample-table');
    expect(words('sample-table')).toEqual(['jeruk nipis', 'gelas', 'sendok', 'gula', 'botol', 'roti']);
    expect(words('sample-animals')).toEqual(['kucing', 'anjing', 'burung', 'ayam', 'sapi', 'kambing']);
    await here.library.openSample();
    expect(here.library.items).toHaveLength(12);
  });

  it('opens as it was left, without undoing changes or bringing back deleted words', async () => {
    await here.library.openSample();
    await here.library.updateItem('sample-table-glass', () => ({ expression: 'gelas kaca', flagged: true }));
    await here.library.deleteItem('sample-table-bread');
    await here.library.addClip('sample-table-glass', sound(), 'recorded', 1);
    await here.library.openSample();
    expect(words('sample-table')).toEqual(['jeruk nipis', 'gelas kaca', 'sendok', 'gula', 'botol']);
    expect(here.library.clipsOf('sample-table-glass')).toHaveLength(2);
  });

  it('comes back after being deleted, and leaves the other set deleted', async () => {
    await here.library.openSample();
    await here.library.deleteLesson('sample-animals');
    await here.library.deleteLesson('sample-table');
    expect(here.library.languages).toEqual([]);
    await here.library.openSample();
    expect(here.library.lessons.map((lesson) => lesson.id)).toEqual(['sample-table']);
    await here.library.restoreSample();
    expect(here.library.lessons).toHaveLength(2);
  });

  it('joins the animals someone already had from the first release', async () => {
    const { sampleChanges } = await import('../../src/lib/sample');
    // A library from before the table set existed, with a change in it.
    await here.library.write(() => sampleChanges().filter((change) => change.store === 'languages' || ('put' in change && /animals|sample-item|sample-clip|sample-added/.test(change.put.id))));
    await here.library.updateItem('sample-item-cat', () => ({ note: 'mine' }));
    await here.library.openSample();
    expect(here.library.lessons.map((lesson) => lesson.id).toSorted()).toEqual(['sample-animals', 'sample-table']);
    expect(here.library.item('sample-item-cat')!.note).toBe('mine');
    expect(here.library.languages).toHaveLength(1);
  });
});

describe('routines', () => {
  async function routine() {
    const lesson = await here.library.createLesson({ language: 'Test language', title: 'Tea', level: 'routines', cues: [{ cue: 'Boil' }, { cue: 'Pour' }] });
    await here.library.updateLesson(lesson, () => ({ passes: [{ id: 'asked', name: 'Questions' }] }));
    const [boil, pour] = here.library.cardsOf(lesson);
    return { lesson, boil: boil!, pour: pour! };
  }

  it('keep each way of telling a step apart from the first', async () => {
    const { lesson, boil } = await routine();
    const ids = await Promise.all([here.library.addItem(lesson, { stepId: boil.id, passId: 'asked' }), here.library.addItem(lesson, { stepId: boil.id, passId: 'asked' })]);
    expect(ids[0]).toBe(ids[1]); // asked for twice at once, made once
    await here.library.addClip(ids[0], sound(), 'recorded', 2);
    expect(here.library.cardsOf(lesson)).toHaveLength(2);
    expect(here.library.told(boil, '')).toBe(boil);
    expect(here.library.told(boil, 'asked')!.id).toBe(ids[0]);
    expect(here.library.cueOf(here.library.item(ids[0])!)).toBe('Boil');
    expect(here.library.clipsOf(boil.id)).toHaveLength(0);
    expect(here.library.progress(lesson)).toMatchObject({ items: 3, recorded: 1 });
  });

  it('move and delete a step along with everything told about it', async () => {
    const { lesson, boil, pour } = await routine();
    const other = await here.library.addItem(lesson, { stepId: boil.id, passId: 'asked' });
    await here.library.moveItem(boil.id, 1);
    expect(here.library.cardsOf(lesson).map((item) => item.id)).toEqual([pour.id, boil.id]);
    expect(here.library.item(other)!.order).toBe(1);
    const undo = await here.library.deleteItem(boil.id);
    expect(here.library.item(other)).toBeUndefined();
    await undo();
    expect(here.library.item(other)).toBeDefined();
  });

  it('can drop one way of telling it, and bring it back', async () => {
    const { lesson, boil } = await routine();
    const other = await here.library.addItem(lesson, { stepId: boil.id, passId: 'asked' });
    const undo = await here.library.deletePass(lesson, 'asked');
    expect(here.library.lesson(lesson)!.passes).toEqual([]);
    expect(here.library.item(other)).toBeUndefined();
    await undo();
    expect(here.library.lesson(lesson)!.passes).toEqual([{ id: 'asked', name: 'Questions' }]);
    expect(here.library.item(other)).toBeDefined();
  });
});

describe('stories', () => {
  async function story() {
    const lesson = await here.library.createLesson({ language: 'Test language', title: 'The river', level: 'stories' });
    const telling = await here.library.addTelling(lesson, sound(), 'recorded', 90);
    const lines = [{ id: 'l1', at: 12, text: 'They crossed the wide river', checkedAt: null, marks: [{ id: 'm1', from: 17, to: 27 }] }, { id: 'l2', at: 20, text: 'The Wide River again', checkedAt: null, marks: [{ id: 'm2', from: 4, to: 14 }] }];
    await here.library.updateItem(telling, () => ({ lines }));
    return { lesson, telling };
  }

  it('turn a marked phrase into a word that remembers where it was heard', async () => {
    const { lesson, telling } = await story();
    const id = await here.library.keepWord(telling, 'l1', 'm1');
    expect(here.library.item(id)).toMatchObject({ expression: 'wide river', flagged: true, origin: { itemId: telling, lineId: 'l1', at: 12, context: 'They crossed the wide river' } });
    expect(here.library.item(telling)!.lines![0]!.marks[0]!.itemId).toBe(id);
    // The same phrase later on is the same word.
    expect(await here.library.keepWord(telling, 'l2', 'm2')).toBe(id);
    expect(here.library.keptFrom(lesson)).toHaveLength(1);
    expect(here.library.cardsOf(lesson)).toEqual([]);
    expect(here.library.heard(here.library.itemsOf(lesson))).toEqual([]); // not a recording to quiz on, and the word has none yet
    await expect(here.library.keepWord(telling, 'l1', 'gone')).rejects.toThrow(/no longer/);
  });

  it('from the first release open with their old text line by line, and go back exactly as they were', async () => {
    const lesson = await here.library.createLesson({ language: 'Test language', title: 'The trip', level: 'stories' });
    const part = await here.library.addItem(lesson, { cue: 'On the train', expression: 'We left early.\r\n\nThe river was high.' });
    const quiet = await here.library.addItem(lesson, { cue: 'Walking home' });
    await here.library.addClip(part, sound(), 'recorded', 90);
    await here.library.updateItem(part, () => ({ note: 'Which stop?' }));
    await here.library.check(part, true);
    const before = here.library.item(part)!;

    const undo = await here.library.asTelling(part);
    const telling = here.library.tellingsOf(lesson)[0]!;
    expect(telling).toMatchObject({ id: part, cue: 'On the train', note: 'Which stop?', expression: before.expression });
    expect(telling.lines).toMatchObject([{ at: 0, text: 'We left early.', checkedAt: before.checked!.at }, { at: null, text: 'The river was high.', checkedAt: before.checked!.at }]);
    expect(here.library.mainClip(telling)!.seconds).toBe(90);
    expect(here.library.cardsOf(lesson).map((item) => item.id)).toEqual([quiet]);

    await undo();
    expect(here.library.item(part)).toEqual({ ...before, updatedAt: expect.any(Number) });
    expect(here.library.tellingsOf(lesson)).toEqual([]);
  });

  it('only open as a recording when there is one', async () => {
    const lesson = await here.library.createLesson({ language: 'Test language', title: 'The trip', level: 'stories' });
    const part = await here.library.addItem(lesson, { cue: 'Walking home', expression: 'We walked.' });
    await (await here.library.asTelling(part))();
    expect(here.library.item(part)!.kind).toBeUndefined();
    expect(here.library.item(part)!.expression).toBe('We walked.');
  });

  it('keep the word and its sentence when the recording is deleted', async () => {
    const { lesson, telling } = await story();
    const id = await here.library.keepWord(telling, 'l1', 'm1');
    await here.library.deleteItem(telling);
    expect(here.library.keptFrom(lesson).map((item) => item.id)).toEqual([id]);
    expect(here.library.item(id)!.origin!.context).toBe('They crossed the wide river');
  });
});

describe('backup', () => {
  /** Unpacks a real backup, damages it, and packs it again. */
  async function altered(change: (body: any, files: Record<string, Uint8Array>) => void, level: 0 | 9 = 0) {
    await here.library.openSample();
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
    await later();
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

  it('has every language in it, lessons or not, and one lesson only has its own', async () => {
    const { lesson } = await lessonWith(here);
    const started = await here.library.createLanguage('Another');
    const whole = await bytesOf(await here.createBackup(here.library));
    expect((await here.readBackup(whole)).languages.map((entry) => entry.name).toSorted()).toEqual(['Another', 'Test language']);
    expect((await here.readBackup(await bytesOf(await here.createBackup(here.library, lesson)))).languages.map((entry) => entry.name)).toEqual(['Test language']);

    // Two of the same name stay two, unless they're one and the same.
    const there = await device();
    const theirs = await there.library.createLanguage('another');
    expect(await there.restoreBackup(there.library, whole)).toEqual({ added: 2, updated: 0, copied: 0 });
    expect(there.library.languages.map((entry) => entry.id).toSorted()).toEqual([theirs, started, there.library.lesson(lesson)!.languageId].toSorted());
    expect(await there.restoreBackup(there.library, whole)).toEqual({ added: 0, updated: 0, copied: 0 });
  });

  it('moves a language that has only been started, and says that it did', async () => {
    const started = await here.library.createLanguage('Test language');
    const file = await bytesOf(await here.createBackup(here.library));
    const there = await device();
    expect(await there.restoreBackup(there.library, file)).toEqual({ added: 0, updated: 0, copied: 0, besides: { languages: 1, lessons: 0, recordings: 0 } });
    expect(there.library.languages).toEqual(here.library.languages);
    expect((await there.readAll('languages')).map(({ id }) => id)).toEqual([started]);
    expect(await there.restoreBackup(there.library, file)).toEqual({ added: 0, updated: 0, copied: 0 });

    // The same goes for whatever else comes without an item.
    await there.library.createLesson({ languageId: started, title: 'Empty', level: 'stories' });
    const { cup } = await lessonWith(there);
    const all = await bytesOf(await there.createBackup(there.library));
    const { id } = there.library.clipsOf(cup)[0]!;
    await there.library.deleteClip(id);
    expect(await there.restoreBackup(there.library, all)).toEqual({ added: 0, updated: 0, copied: 0, besides: { languages: 0, lessons: 0, recordings: 1 } });
    expect(there.library.clipsOf(cup).map((clip) => clip.id)).toEqual([id]);
    await there.library.deleteLesson(there.library.lessons.find((lesson) => lesson.title === 'Empty')!.id);
    expect(await there.restoreBackup(there.library, all)).toMatchObject({ besides: { languages: 0, lessons: 1 } });
  });

  /** Everything a library can hold, including what the first release didn't have. */
  async function full(at: Device) {
    const base = await lessonWith(at);
    const routine = await at.library.createLesson({ languageId: at.library.lesson(base.lesson)!.languageId, title: 'Tea', level: 'routines', about: 'At home', cues: [{ cue: 'Boil' }] });
    await at.library.updateLesson(routine, () => ({ passes: [{ id: 'asked', name: 'Questions' }] }));
    await at.library.addPhoto(routine, new Blob([new Uint8Array([4, 4, 4])], { type: 'image/jpeg' }));
    const [step] = at.library.cardsOf(routine);
    const other = await at.library.addItem(routine, { stepId: step!.id, passId: 'asked' });
    await at.library.addClip(other, sound([6, 6]), 'recorded', 3);
    const story = await at.library.createLesson({ languageId: at.library.lesson(base.lesson)!.languageId, title: 'The river', level: 'stories' });
    await at.library.updateLesson(story, () => ({ speaker: 'Auntie' }));
    const telling = await at.library.addTelling(story, sound([7, 7, 7]), 'recorded', 90);
    await at.library.updateItem(telling, () => ({ lines: [{ id: 'l1', at: 1.5, text: 'a wide river', checkedAt: 9, marks: [{ id: 'm1', from: 2, to: 12 }] }] }));
    const word = await at.library.keepWord(telling, 'l1', 'm1');
    await at.library.updateItem(base.cup, () => ({ expression: 'kom' }));
    await at.library.check(base.cup, true);
    return { ...base, routine, step: step!.id, other, story, telling, word };
  }
  const rowsOf = ({ library }: Device) => (['languages', 'lessons', 'items', 'clips'] as const).map((name) => [...library[name]].sort((a, b) => a.id.localeCompare(b.id)));

  it('carries routines, stories, words kept from them and checks to another device', async () => {
    const { routine } = await full(here);
    const file = await bytesOf(await here.createBackup(here.library));
    const there = await device();
    await there.restoreBackup(there.library, file);
    expect(rowsOf(there)).toEqual(rowsOf(here));
    expect(await there.readAll('blobs')).toHaveLength(6);
    expect(await there.restoreBackup(there.library, file)).toEqual({ added: 0, updated: 0, copied: 0 });
    expect(rowsOf(there)).toEqual(rowsOf(here));
    expect(await there.readAll('blobs')).toHaveLength(6);
    expect(there.library.lesson(routine)!.photos).toHaveLength(1);
  });

  it('adds the setting photos and ways of telling from both sides', async () => {
    const { routine, step } = await full(here);
    const file = await bytesOf(await here.createBackup(here.library));
    const there = await device();
    await there.restoreBackup(there.library, file);
    await later();
    await there.library.addPhoto(routine, new Blob([new Uint8Array([8])], { type: 'image/jpeg' }));
    await there.library.updateLesson(routine, (lesson) => ({ passes: [...lesson.passes!, { id: 'heard', name: 'As a story' }] }));
    await there.library.addItem(routine, { stepId: step, passId: 'heard' });
    await there.library.addClip(`${step}-asked`, sound([1, 1]), 'recorded', 1);
    await here.library.addPhoto(routine, new Blob([new Uint8Array([9])], { type: 'image/jpeg' }));
    await here.restoreBackup(here.library, await bytesOf(await there.createBackup(there.library)));
    expect(here.library.lesson(routine)!.photos).toHaveLength(3);
    expect(here.library.lesson(routine)!.passes!.map((pass) => pass.id)).toEqual(['asked', 'heard']);
    expect(here.library.clipsOf(`${step}-asked`)).toHaveLength(2);
    await here.readBackup(await bytesOf(await here.createBackup(here.library)));
  });

  it('writes a telling whose step is gone as a card of its own', async () => {
    const { step, other } = await full(here);
    await here.library.write(() => [{ store: 'items', remove: step }]);
    const { items } = await here.readBackup(await bytesOf(await here.createBackup(here.library)));
    expect(items.find((item) => item.id === other)).not.toHaveProperty('stepId');
  });

  const newDamage: [string, (body: any) => void][] = [
    ['a telling without its step', (body) => { body.items.find((item: any) => item.stepId).stepId = 'gone'; }],
    ['a telling without its pass', (body) => { delete body.items.find((item: any) => item.stepId).passId; }],
    ['a telling in a pass its lesson doesn’t have', (body) => { body.lessons.find((lesson: any) => lesson.passes).passes = []; }],
    ['a mark outside its line', (body) => { body.items.find((item: any) => item.lines).lines[0].marks[0].to = 99; }],
    ['a line that isn’t text', (body) => { body.items.find((item: any) => item.lines).lines[0].text = 4; }],
    ['a kind of item it doesn’t know', (body) => { body.items.find((item: any) => item.kind).kind = 'other'; }],
    ['a setting photo that isn’t there', (body) => { body.lessons.find((lesson: any) => lesson.photos).photos[0].id = 'gone'; }],
    ['a check without its wording', (body) => { delete body.items.find((item: any) => item.checked).checked.text; }],
    ['a word with a broken way back', (body) => { body.items.find((item: any) => item.origin).origin.at = 'soon'; }],
  ];
  it.each(newDamage)('refuses %s', async (_name, change) => {
    await full(here);
    const files = unzipSync(await bytesOf(await here.createBackup(here.library)));
    const body = JSON.parse(strFromU8(files['library.json']!));
    change(body);
    files['library.json'] = strToU8(JSON.stringify(body));
    await expect(here.readBackup(zipSync(files as Zippable, { level: 0 }))).rejects.toThrow(/damaged/);
  });

  it('opens a backup from the first release and adds nothing to its rows', async () => {
    const file = await altered((body) => { body.version = 1; });
    const { items, lessons } = await here.readBackup(file);
    for (const row of [...items, ...lessons]) for (const field of ['checked', 'kind', 'lines', 'stepId', 'passId', 'origin', 'about', 'photos', 'passes', 'speaker', 'idea']) expect(row).not.toHaveProperty(field);
  });

  const own = (body: any) => body.items.find((item: any) => item.image?.kind === 'blob');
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
    expect(there.library.lessons).toEqual([]);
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
    await here.library.openSample();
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
    await here.library.openSample();
    await here.library.addClip('sample-item-cat', new Blob([new Uint8Array([1])], { type: 'text/html' }), 'imported', null);
    await expect(here.createBackup(here.library)).rejects.toThrow(/nothing was saved/);
  });

  it('brings edits to the sample lesson onto a newer device', async () => {
    await here.library.openSample();
    await here.library.updateItem('sample-item-cat', () => ({ flagged: true }));
    const file = await bytesOf(await here.createBackup(here.library));
    const there = await device();
    await there.library.openSample();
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
      await later();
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
      await later();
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
    expect(await there.restoreBackup(there.library, file)).toMatchObject({ added: 14 });
  });

  it('explains files that are not backups, and ones from a newer version', async () => {
    await expect(here.readBackup(strToU8('hello'))).rejects.toThrow(/isn’t a Glean backup/);
    await expect(here.readBackup(zipSync({ 'other.txt': strToU8('x') }))).rejects.toThrow(/isn’t a Glean backup/);
    const newer = await altered((body) => { body.version = 3; });
    await expect(here.readBackup(newer)).rejects.toThrow(/newer version/);
  });
});
