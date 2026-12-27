import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkRows, createBackup, readBackup, restoreBackup } from '../../src/lib/backup';
import { choose, current, Store } from '../../src/lib/db';
import { library, Library } from '../../src/lib/library.svelte';
import { grade, intervals, plan, retry, valid } from '../../src/lib/practice';
import { HISTORY } from '../../src/lib/recall-history';
import { isChecked, type Item } from '../../src/lib/types';

const start = Date.UTC(2026, 10, 27, 12);
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const picture = new Blob(['image'], { type: 'image/jpeg' });
const sound = new Blob(['voice'], { type: 'audio/mp4' });
const clock = (time: number) => vi.spyOn(Date, 'now').mockReturnValue(time);
let lesson: string;
let word: string;
const words = () => library.itemsOf(lesson);
const entry = () => library.item(word)!;
const round = () => plan(words());
const first = () => round().queue[0]!;

beforeEach(async () => {
  clock(start);
  globalThis.indexedDB = new IDBFactory();
  choose('glean-test');
  await current().close();
  await library.load();
  lesson = await library.createLesson({ language: 'Test', level: 'words' });
  word = await library.addItem(lesson, { cue: 'Water', expression: 'agua' });
});
afterEach(() => vi.restoreAllMocks());

describe('spaced recall', () => {
  it('uses only complete pairs, with no spelling required and no long story as a vocabulary prompt', async () => {
    await library.addItem(lesson, { expression: 'alone' });
    await library.addItem(lesson, { cue: 'Only a cue', expression: ' ' });
    const spoken = await library.addItem(lesson, { image: picture });
    await library.addClip(spoken, sound, 'recorded', 1);
    const prompt = round().queue.find(p => p.id === spoken)!;
    expect(valid(prompt)).toBe(true);
    expect(round().fresh).toBe(2);
    expect(plan([{ ...entry(), kind: 'telling' }]).queue).toHaveLength(0);
    await grade(prompt, 'good');
    expect(library.item(spoken)?.expression).toBe('');
    expect(library.item(spoken)?.checked).toBeUndefined();
  });

  it('uses the original recording and inherited prompt in a routine and avoids asking two versions together', async () => {
    const other: Item = { ...entry(), id: 'other', stepId: word, passId: 'pass', cue: '', expression: 'el agua' };
    expect(plan([other]).fresh).toBe(1);
    expect(plan([entry(), other]).queue).toHaveLength(1);
    await library.updateItem(word, () => ({ cue: '' }));
    expect(plan([other]).queue).toHaveLength(0);
  });

  it('starts both ways, gives the oldest due practice priority, then bookmarks, without a giant first round', async () => {
    await grade(first(), 'again');
    const ids = await library.addList(lesson, Array.from({ length: 230 }, (_, i) => ({ cue: 'cue-' + i, expression: 'form-' + i })));
    await library.updateItem(ids[0]!, () => ({ flagged: true }));
    await library.answer(ids[1]!, false);
    clock(start + day);
    const { due, fresh, queue } = round();
    expect([due, fresh]).toEqual([1, 230]);
    expect(queue).toHaveLength(10);
    expect(queue.slice(0, 3).map(p => p.id)).toEqual([word, ids[0], ids[1]]);
    expect(new Set(queue.map(p => p.direction)).size).toBe(2);
    expect(round().queue).toStrictEqual(queue);
    expect(plan([])).toEqual({ next: null, due: 0, fresh: 0, queue: [] });
  });

  it('indexes the takes once per library snapshot even when planning outside a reactive effect', () => {
    let reads = 0;
    const items = Array.from({ length: 250 }, (_, i) => ({ ...entry(), id: 'term-' + i, expression: '' }));
    library.clips = items.map(({ id, createdAt, updatedAt }) => ({
      id: 'take-' + id, createdAt, updatedAt, seconds: 1, source: 'recorded',
      media: { kind: 'blob', id: 'sound-' + id },
      get itemId() { reads++; return id; },
    }));
    expect(plan(items).fresh).toBe(items.length);
    expect(plan(items).fresh).toBe(items.length);
    expect(reads).toBeLessThanOrEqual(items.length * 2);
    library.clips = library.clips.slice(1);
    expect(plan(items).fresh).toBe(items.length - 1);
  });

  it('previews real intervals, rejects duplicate answers and keeps practice distinct from quiz and speaker evidence', async () => {
    await library.check(word, true);
    const before = entry();
    const prompt = first();
    expect(intervals(prompt)).toEqual({ again: 10 * minute, hard: 15 * minute, good: 2 * day });
    expect(await Promise.all([grade(prompt, 'good'), grade(prompt, 'again')])).toEqual([true, false]);
    expect(valid(prompt)).toBe(false);
    expect(retry(prompt)).toBeUndefined();
    const { recall, ...unchanged } = entry();
    expect(unchanged).toEqual(before);
    expect(isChecked(entry())).toBe(true);
    expect(recall).toMatchObject([{ grade: 'good', direction: 'listen', due: start + 2 * day }]);
    expect(round()).toEqual({ queue: [], due: 0, fresh: 0, next: start + 12 * hour });
    clock(start + 12 * hour);
    expect(first()).toMatchObject({ id: word, direction: 'say', fresh: false });
    expect(intervals(first()).good).toBe(2 * day);
    await grade(first(), 'good');
    expect(round().next).toBe(start + 2 * day);
    clock(start + 2 * day);
    expect(first().direction).toBe('listen');
    expect(intervals(first()).good).toBeGreaterThan(2 * day);
  });

  it('keeps the missed side due, supports a short corrective retry, and rechecks after a lapse', async () => {
    const initial = first();
    await grade(initial, 'again');
    expect(round().next).toBe(start + 10 * minute);
    expect(plan(words(), start + day).queue[0]?.direction).toBe('listen');
    clock(start + minute);
    const correction = retry(initial)!;
    expect(valid(correction)).toBe(true);
    expect(intervals(correction).good).toBeLessThanOrEqual(day);
    await grade(correction, 'good');
    expect(entry().recall).toHaveLength(2);
    expect(valid(correction)).toBe(false);
    expect(round().due).toBe(0);
    clock(round().next!);
    await grade(first(), 'good');
    clock(round().next!);
    expect(first().direction).toBe('listen');
    await grade(first(), 'again');
    expect(entry().recall?.at(-1)?.state).toBe(3);
    expect(round().next).toBe(Date.now() + 10 * minute);
  });

  it('keeps the recall history through bookmark and note edits, starts over for new evidence, and rejects stale grades', async () => {
    const shown = first();
    await library.updateItem(word, () => ({ flagged: true, note: 'context' }));
    await library.check(word, true);
    expect(valid(shown)).toBe(true);
    await grade(shown, 'good');
    await library.updateItem(word, () => ({ note: 'new context' }));
    expect(round().fresh).toBe(0);
    await library.updateItem(word, () => ({ expression: 'otra' }));
    expect(round().fresh).toBe(1);
    expect(isChecked(entry())).toBe(false);
    const written = first();
    await library.addClip(word, sound, 'recorded', 1);
    expect(await grade(written, 'again')).toBe(false);
    const recorded = first();
    await library.addClip(word, sound, 'recorded', 2);
    expect(valid(recorded)).toBe(false);
    const replacement = first();
    await library.deleteItem(word);
    expect(await grade(replacement, 'good')).toBe(false);
    expect(library.item(word)).toBeUndefined();
  });

  it('rechecks the exact prompt inside the serialized write after another tab changes the cue', async () => {
    const prompt = first();
    await current().commit([{ store: 'items', put: { ...entry(), cue: 'Changed' } }]);
    expect(await grade(prompt, 'good')).toBe(false);
    expect(entry().recall).toBeUndefined();
    expect(entry().cue).toEqual('Changed');
  });

  it('persists real schedules offline, then exports and restores without leaking practice into another account', async () => {
    await library.addClip(word, sound, 'recorded', 1);
    await grade(first(), 'hard');
    const after = new Library();
    await after.load();
    expect(after.item(word)).toEqual(entry());
    expect(round().next).toBe(start + 15 * minute);
    const bytes = new Uint8Array(await (await createBackup(library)).arrayBuffer());
    expect((await readBackup(bytes)).items[0]?.recall).toStrictEqual(entry().recall);
    const other = new Store('glean-another-account');
    expect((await other.rows()).items).toHaveLength(0);
    await other.close();
    await current().close();
    globalThis.indexedDB = new IDBFactory();
    await library.load();
    expect(round().fresh).toBe(0);
    expect(library.item(word)).toBeUndefined();
    await restoreBackup(library, bytes);
    expect(round().next).toBe(start + 15 * minute);
    clock(round().next!);
    expect(first().direction).toBe('listen');
    expect(await grade(first(), 'good')).toBe(true);
    expect(entry().recall).toHaveLength(2);
  });

  it('moves on from the short step even when all correct answers require effort', async () => {
    await grade(first(), 'hard');
    clock(round().next!);
    expect(first().direction).toBe('listen');
    expect(intervals(first()).hard).toBe(day);
    await grade(first(), 'hard');
    clock(round().next!);
    expect(first().direction).toBe('say');
    await grade(first(), 'hard');
    clock(round().next!);
    await grade(first(), 'hard');
    expect(round().next! - Date.now()).toBeGreaterThan(10 * hour);
  });

  it('can restore a deleted photo prompt before trash collection without losing its schedule', async () => {
    await library.setPicture(word, picture);
    const original = entry().image;
    await grade(first(), 'good');
    const bytes = new Uint8Array(await (await createBackup(library)).arrayBuffer());
    await library.deleteItem(word);
    await restoreBackup(library, bytes);
    await library.emptyTrash();
    expect(entry().image).toEqual(original);
    expect(round().fresh).toBe(0);
    expect(round().next).toBe(start + 12 * hour);
    expect((await readBackup(bytes)).media.size).toBe(1);
    expect((await current().all('blobs'))).toHaveLength(1);
  });

  it('retains bounded memory and valid intervals across many reviews and long gaps', async () => {
    for (let i = 0; i < 95; i++) {
      const prompt = first();
      const options = intervals(prompt);
      expect(options.again).toBe(10 * minute);
      expect(options.hard).toBeGreaterThanOrEqual(options.again);
      expect(options.good).toBeGreaterThanOrEqual(options.hard);
      const rating = i % 17 === 0 ? 'again' : i % 9 === 0 ? 'hard' : 'good';
      await grade(prompt, rating);
      expect(entry().recall?.at(-1)?.due).toBe(Date.now() + options[rating]);
      expect(round().next).toBeGreaterThan(Date.now());
      checkRows({ languages: library.languages, lessons: library.lessons, items: words(), clips: [] }, new Map());
      clock(round().next! + (i % 19 === 0 ? 30 * day : 0));
    }
    for (const direction of ['listen', 'say']) {
      expect(entry().recall?.filter(row => row.direction === direction)).toHaveLength(HISTORY);
    }
  });
});
