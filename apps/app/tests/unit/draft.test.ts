import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { overlaps, type Draft } from '../../src/lib/draft';
import { checked } from '../../src/lib/sync-files';
import { reconcile } from '../../src/lib/sync-merge';

const draft = (): Draft => ({
  id: crypto.randomUUID(), title: '  Making tea  ', language: 'Suggestion', level: 'routines',
  createdAt: Date.now(), expiresAt: Date.now() + 60_000,
  entries: [
    { cue: ' Boil water ', expression: ' Té ', note: ' Formal ' },
    { cue: 'Pour', expression: '', note: '' },
  ],
});
const destination = { newLanguage: ' Selected ' };

async function device(first = false) {
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('BroadcastChannel', undefined);
  const { Library } = await import('../../src/lib/library.svelte');
  const db = await import('../../src/lib/db');
  const { change } = await import('../../src/lib/device');
  await change(device => {
    device.account = 'one';
    if (first) device.first = 'one';
  });
  db.choose(first ? db.FIRST : db.libraryOf('one'));
  const open = async () => {
    const library = new Library();
    await library.load();
    return library;
  };
  return { ...db, change, open, library: await open() };
}

afterEach(() => vi.unstubAllGlobals());

describe('reviewed lesson drafts', () => {
  it('flags exact matches on the corresponding side, including earlier rows, without erasing distinctive sounds', async () => {
    const { library } = await device();
    const lesson = await library.addDraft(draft(), destination);
    const entries = [
      ['boil\t  WATER', 'other'], ['Another', 'TE\u0301'], ['Té', 'Boil water'], ['new', 'te'],
      [' NEW ', ''], ['another one', ' OTHER '], ['unseen', ''], ['', ''],
    ].map(([cue, expression]) => ({ cue: cue!, expression: expression!, note: '' }));
    expect(overlaps(entries, library.itemsOf(lesson))).toEqual([true, true, false, false, true, true, false, false]);
    expect(overlaps(entries.slice(0, 2), [])).toEqual([false, false]);
  });

  it('saves only the reviewed fields, atomically and offline, into the selected language', async () => {
    const { library, open, current } = await device();
    const input = draft();
    Object.assign(input.entries[0]!, { checked: { text: 'Té', at: 1 }, flagged: true, right: 10, image: {}, stepId: 'bogus' });
    const changed = vi.fn();
    library.changed = changed;
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const save = library.addDraft(input, destination, 'one');
    input.entries.reverse();
    input.title = 'Edited after approval';
    expect(await save).toBe(input.id);
    expect(changed).toHaveBeenCalledExactlyOnceWith(false);
    const again = await open();
    expect(again.languages).toMatchObject([{ name: 'Selected', sample: false }]);
    expect(again.lesson(input.id)).toMatchObject({ title: 'Making tea', level: 'routines', languageId: again.languages[0]!.id, sample: false });
    expect(again.cardsOf(input.id)).toMatchObject([
      { order: 0, cue: 'Boil water', expression: 'Té', note: 'Formal', image: null, right: 0, flagged: false },
      { order: 1, cue: 'Pour', expression: '', note: '' },
    ]);
    expect(again.itemsOf(input.id)[0]).not.toHaveProperty('checked');
    expect(again.progress(input.id)).toEqual({ items: 2, recorded: 0, written: 1, checked: 0, flagged: 0 });
    expect(globalThis.fetch).not.toHaveBeenCalled();
    const before = await current().version();
    await again.addDraft(input, { newLanguage: 'Different destination' }, 'one');
    expect(await current().version()).toBe(before);
  });

  it('keeps approved lessons separate from the disposable sample, even with the same language name', async () => {
    const { library } = await device();
    await library.openSample();
    const sample = library.languages.find(language => language.sample)!;
    const input = draft();
    await expect(library.addDraft(input, { languageId: sample.id })).rejects.toThrow();
    await library.addDraft(input, { newLanguage: sample.name });
    expect(library.lesson(input.id)?.languageId).not.toBe(sample.id);
    await library.deleteLanguage(sample.id);
    expect(library.itemsOf(input.id)).toHaveLength(2);
  });

  it('leaves one copy after a simultaneous save, a speaker correction and a retry', async () => {
    const { library, open } = await device(true);
    const languageId = await library.createLanguage('Chosen');
    const other = await open();
    const input = { ...draft(), level: 'words' as const };
    await Promise.all([library, other].map(tab => tab.addDraft(input, { languageId }, 'one')));
    const id = library.itemsOf(input.id)[0]!.id;
    await library.updateItem(id, () => ({ expression: 'Corrected' }));
    await library.check(id, true);
    await other.addDraft(input, destination, 'one');
    expect(other.item(id)?.checked?.text).toBe('Corrected');
    expect(other.lessons).toMatchObject([{ level: 'words', languageId }]);
    expect(other.languages).toHaveLength(1);
    expect(other.items).toHaveLength(2);
  });

  it('fails closed after an account change, including an earlier library claim', async () => {
    const { library, readRows, change, Store, libraryOf } = await device();
    const save = () => library.addDraft(draft(), destination, 'one');
    let release!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    const before = library.write(async () => { await hold; return []; });
    const queued = save();
    await change(d => { d.account = 'two'; });
    release();
    await before;
    await expect(queued).rejects.toThrow();
    await expect(library.addDraft(draft(), destination, 'two')).rejects.toThrow();
    await change(d => { d.account = d.first = 'one'; });
    await expect(save()).rejects.toThrow();
    const other = new Store(libraryOf('two'));
    expect(await readRows()).toStrictEqual(await other.rows());
    expect(library.languages).toEqual([]);
    await other.close();
  });

  it('preserves unrelated saved material that already uses one of the proposed keys', async () => {
    const { library, readRows } = await device();
    const input = draft();
    const other = await library.createLesson({ language: 'Other', level: 'words', cues: [{ cue: 'Existing' }] });
    const item = library.itemsOf(other)[0]!;
    await library.write(() => [
      { store: 'items', remove: item.id },
      { store: 'items', put: { ...item, id: `mcp-${input.id}-1` } },
    ]);
    const before = await readRows();
    await expect(library.addDraft(input, destination)).rejects.toThrow();
    expect(await readRows()).toStrictEqual(before);
  });

  it('rejects invalid edits and disappeared destinations without committing partial rows', async () => {
    const { library, readRows } = await device();
    const input = draft();
    const entry = input.entries[0]!;
    const bad = [{ cue: ' ' }, { cue: 'a'.repeat(201) }, { expression: 'a'.repeat(301) }, { note: 'a'.repeat(1001) }];
    for (const entries of [[], Array(101).fill(entry), ...bad.map(patch => [entry, { ...entry, ...patch }])]) {
      await expect(library.addDraft({ ...input, entries }, destination)).rejects.toThrow();
    }
    await expect(library.addDraft(input, { languageId: 'gone' })).rejects.toThrow();
    await expect(library.addDraft(input, { newLanguage: ' ' })).rejects.toThrow();
    await expect(library.addDraft({ ...input, id: '../invalid' }, destination)).rejects.toThrow();
    await expect(library.addDraft({ ...input, title: 'a'.repeat(101) }, destination)).rejects.toThrow();
    expect(await readRows()).toStrictEqual({ languages: [], lessons: [], items: [], clips: [] });
  });

  it('keeps stable identities across devices, sync, backup restore and retry', async () => {
    const input = draft();
    const here = await device();
    const base = await here.readRows();
    await here.library.addDraft(input, destination);
    const local = await here.readRows();
    const { createBackup } = await import('../../src/lib/backup');
    const file = new Uint8Array(await (await createBackup(local)).arrayBuffer());
    const there = await device();
    await there.library.addDraft(input, destination);
    const { rows, conflicts } = reconcile(base, local, await there.readRows());
    expect(conflicts).toBe(0);
    expect(rows.items).toHaveLength(2);
    expect(rows.languages).toHaveLength(1);
    expect(checked({ version: 1, rows, files: [] }).rows).toStrictEqual(rows);
    const fresh = await device();
    const { restoreBackup } = await import('../../src/lib/backup');
    await restoreBackup(fresh.library, file);
    await fresh.library.addDraft(input, destination);
    expect(await fresh.readRows()).toStrictEqual(local);
  });
});
