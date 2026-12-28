import { describe, expect, it } from 'vitest';
import { cueFromName } from '../../src/lib/files';
import { pack, rowsOf, squares } from '../../src/lib/pack';
import { entriesOf, readList } from '../../src/lib/paste';
import { readPrefs } from '../../src/lib/prefs.svelte';
import { fold, matcher } from '../../src/lib/search';
import { addMark, editLine, endOf, joinLine, lineAt, linesOf, newLine, pasteLines, plainText, rebase, segments, splitLine, wordAt } from '../../src/lib/transcript';
import type { Item, Line } from '../../src/lib/types';
import { History } from '../../src/lib/undo';

const line = (text: string, at: number | null = null): Line => newLine(text, at);
const marked = (text: string, ...words: string[]): Line => words.reduce((entry, word) => addMark(entry, text.indexOf(word), text.indexOf(word) + word.length)!.line, line(text));
const texts = (entry: Line) => entry.marks.map((mark) => entry.text.slice(mark.from, mark.to));

describe('transcript marks', () => {
  it('stay on their words while the text around them changes', () => {
    const before = marked('one two three', 'two');
    expect(texts(editLine(before, 'zero one two three'))).toEqual(['two']);
    expect(texts(editLine(before, 'one two three four'))).toEqual(['two']);
    expect(texts(editLine(before, 'one twoo three'))).toEqual(['twoo']);
    expect(texts(editLine(before, 'one etwo three'))).toEqual(['etwo']);
    expect(texts(editLine(before, 'one two, three'))).toEqual(['two']);
    expect(texts(editLine(before, 'one to three'))).toEqual(['to']);
    expect(texts(editLine(before, 'one three'))).toEqual([]);
    expect(texts(editLine(marked('one two three', 'three'), 'one two two three'))).toEqual(['three']);
  });

  it('survive any run of edits without leaving their line', () => {
    let seed = 7;
    const random = (most: number) => (seed = (seed * 48271) % 2147483647) % most;
    for (let round = 0; round < 300; round++) {
      let entry = marked('ka taka ta kata taka', 'taka', 'kata');
      for (let i = 0; i < 12; i++) {
        const at = random(entry.text.length + 1);
        const text = random(2) ? entry.text.slice(0, at) + ['a', ' ', 'ka ', 'ta'][random(4)] + entry.text.slice(at) : entry.text.slice(0, at) + entry.text.slice(at + random(5));
        entry = editLine(entry, text);
        for (const mark of entry.marks) {
          expect(mark.from).toBeGreaterThanOrEqual(0);
          expect(mark.to).toBeGreaterThan(mark.from);
          expect(mark.to).toBeLessThanOrEqual(entry.text.length);
        }
        expect(segments(entry).map((part) => part.text).join('')).toBe(entry.text);
      }
    }
  });

  it('go when their words go, and stay when a neighbor does', () => {
    const before = marked('alpha beta gamma', 'alpha', 'gamma');
    expect(texts(editLine(before, 'beta gamma'))).toEqual(['gamma']);
    expect(rebase(before.marks, before.text, '')).toEqual([]);
  });

  it('take in whole words, without the punctuation beside them', () => {
    const text = '“Sadé-mi, ẹ̀kọ́!” she said';
    expect(addMark(line(text), 0, text.length)!.mark).toMatchObject({ from: 1, to: text.length });
    expect(texts(addMark(line(text), 9, 17)!.line)).toEqual(['ẹ̀kọ́']);
    const at = wordAt(text, 11)!;
    expect(text.slice(at.from, at.to)).toBe('ẹ̀kọ́');
    expect(addMark(line('... !'), 0, 5)).toBeNull();
    expect(wordAt('one  two', 4)).toBeNull();
    expect(wordAt('one', 40)).toEqual({ from: 0, to: 3 });
    expect(wordAt('', 40)).toBeNull();
  });

  it('replace an open mark they overlap, but not one already kept as a word', () => {
    const open = marked('one two three', 'two');
    expect(texts(addMark(open, 0, 7)!.line)).toEqual(['one two']);
    const kept = { ...open, marks: open.marks.map((mark) => ({ ...mark, itemId: 'x' })) };
    expect(addMark(kept, 0, 7)).toBeNull();
    expect(addMark(open, 4, 7)!.line.marks).toEqual(open.marks);
  });

  it('cut a line into runs that add up to the whole', () => {
    const entry = marked('one two three', 'one', 'three');
    expect(segments(entry).map((part) => part.text)).toEqual(['one', ' two ', 'three']);
    expect(segments(line('')).length).toBe(0);
  });
});

describe('transcript lines', () => {
  it('take back their check when the wording changes', () => {
    const checked = { ...line('one'), checkedAt: 5 };
    expect(editLine(checked, 'one').checkedAt).toBe(5);
    expect(editLine(checked, 'one!').checkedAt).toBeNull();
  });

  it('split at the caret with their marks, then join back the same', () => {
    const lines = [marked('one two three four', 'two', 'four')];
    const split = splitLine(lines, 0, 8, 12.5);
    expect(split.map((entry) => entry.text)).toEqual(['one two', 'three four']);
    expect(split[1]!.at).toBe(12.5);
    expect(split.flatMap(texts)).toEqual(['two', 'four']);
    const joined = joinLine(split, 1);
    expect(joined.lines.map((entry) => entry.text)).toEqual(['one two three four']);
    expect(joined.caret).toBe(7);
    expect(joined.lines.flatMap(texts)).toEqual(['two', 'four']);
  });

  it('keep a check when only an empty line is split off or joined', () => {
    const checked = { ...line('one'), checkedAt: 5 };
    const split = splitLine([checked], 0, 3, null);
    expect(split[0]!.checkedAt).toBe(5);
    expect(joinLine(split, 1).lines[0]!.checkedAt).toBe(5);
  });

  it('take a pasted passage as one line for each paragraph', () => {
    const pasted = pasteLines([line('before after')], 0, 7, 7, 'one\n\ntwo\r\nthree ');
    expect(pasted.lines.map((entry) => entry.text)).toEqual(['before one', 'two', 'threeafter']);
    expect(pasted).toMatchObject({ index: 2, caret: 5 });
    expect(plainText(pasted.lines)).toBe('before one\ntwo\nthreeafter');
  });

  it('are made from something already written, starting where the recording does', () => {
    expect(linesOf(' one \n\n\r\ntwo\rthree').map(({ at, text }) => [at, text])).toEqual([[0, 'one'], [null, 'two'], [null, 'three']]);
    expect(linesOf(' \n ')).toEqual([]);
  });

  it('are found by the moment being spoken', () => {
    const lines = [line('a', 0), line('b'), line('c', 4), line('d', 9)];
    expect([0, 3.9, 4, 100].map((time) => lineAt(lines, time))).toEqual([0, 0, 2, 3]);
    expect(lineAt([line('a', 3)], 1)).toBe(-1);
    expect([endOf(lines, 0), endOf(lines, 1), endOf(lines, 3)]).toEqual([4, undefined, undefined]);
  });
});

describe('pasted lists', () => {
  it('drop numbers and bullets and skip empty lines', () => {
    expect(readList('1. cup\n2) spoon\n\n• door\n- key\n(4) water').rows.flat()).toEqual(['cup', 'spoon', 'door', 'key', 'water']);
  });

  it('keep numbers and dashes that belong to the words', () => {
    expect(readList('7 days\nwell-made\n-ne').rows.flat()).toEqual(['7 days', 'well-made', '-ne']);
  });

  it('find two columns when most lines agree on them', () => {
    expect(readList('cup = kikombe\nspoon = kijiko\ndoor').rows).toEqual([['cup', 'kikombe'], ['spoon', 'kijiko'], ['door']]);
    expect(readList('one – two\nthree\nfour\nfive').split).toBeNull();
  });

  it('take a tab as columns however few lines have one, and keep an empty first column', () => {
    expect(readList('cup\tkikombe\nspoon\ndoor\n\tkijiko')).toEqual({ split: '\t', rows: [['cup', 'kikombe'], ['spoon'], ['door'], ['', 'kijiko']] });
  });

  it('go in either order, without repeats', () => {
    const pasted = readList('cup = kikombe\ncup = kikombe\nspoon = kijiko');
    expect(entriesOf(pasted, 'expression-cue')).toEqual([{ cue: 'kikombe', expression: 'cup' }, { cue: 'kijiko', expression: 'spoon' }]);
    expect(entriesOf(pasted, 'cue')[0]).toEqual({ cue: 'cup kikombe', expression: '' });
  });
});

describe('search', () => {
  const item = (cue: string, expression: string): Item => ({ id: cue, lessonId: 'l', order: 0, cue, expression, note: '', image: null, flagged: false, mainClipId: null, right: 0, missed: 0, createdAt: 1, updatedAt: 1 });
  it('finds words typed without their accents or special letters', () => {
    expect(fold('Ẹ̀kọ́ ŋɔ́ Ɓaɗe ʼaʼa ꞌal İl ß')).toBe('eko no bade aa al il ss');
    expect(matcher('eko')(item('Lesson', 'Ẹ̀kọ́'))).toBe(true);
    expect(matcher('ẸKỌ')(item('Lesson', 'eko'))).toBe(true);
  });
  it('needs every part, anywhere, and looks at the lesson name too', () => {
    const find = matcher('red  cup');
    expect(find(item('Cup, red', ''))).toBe(true);
    expect(find(item('Cup', ''))).toBe(false);
    expect(find(item('Cup', ''), 'Red things')).toBe(true);
    expect(matcher('  ')(item('', ''))).toBe(true);
  });
  it('distinguishes non-Latin terms instead of treating them as an empty search', () => {
    const terms = [item('Example', 'ምሳሌ'), item('Water', '水')];
    expect(terms.filter((entry) => matcher('水')(entry))).toEqual([terms[1]]);
    expect(terms.filter((entry) => matcher('ምሳሌ')(entry))).toEqual([terms[0]]);
  });
});

describe('names of picture files', () => {
  it('keeps meaningful names and strips separators without losing letters or numbers', () => {
    expect(cueFromName('red_cup-2.jpg')).toBe('Red cup 2');
    expect(cueFromName('ẹja.png')).toBe('Ẹja');
  });
  it('does not teach camera names, screenshots or generated IDs as vocabulary', () => {
    expect(cueFromName('IMG_4032 (1).jpg')).toBe('');
    expect(cueFromName('Screenshot 2026-01-02 at 10.11.12.png')).toBe('');
    expect(cueFromName('1f0c2a9b-77aa-4d10-9a55-0f1e2d3c4b5a.jpg')).toBe('');
  });
});

describe('laying out the table', () => {
  it('stacks two pictures on a phone and sets them side by side on a tablet', () => {
    expect(pack(2, 335, 460, 12).columns).toBe(1);
    expect(pack(2, 960, 560, 20).columns).toBe(2);
  });
  it('always fits, whatever the count', () => {
    for (const [width, height] of [[335, 420], [960, 560], [1240, 640]] as const) {
      for (let count = 1; count <= 40; count++) {
        const { columns, width: w, height: h } = pack(count, width, height, 12);
        const rows = Math.ceil(count / columns);
        expect(columns * w + (columns - 1) * 12).toBeLessThanOrEqual(width + 0.01);
        expect(rows * h + (rows - 1) * 12).toBeLessThanOrEqual(height + 0.01);
        expect(w / h).toBeGreaterThan(0.77);
        expect(w / h).toBeLessThan(1.37);
      }
    }
  });
  it('fills the width when someone picks how many go in a row', () => {
    expect(rowsOf(3, 984, 600, 12)).toMatchObject({ columns: 3, width: 320 });
  });
});

describe('laying out squares to compare', () => {
  const under = () => 40;
  it('makes them as large as they can be, with room for the words', () => {
    const { columns, size } = squares(6, 960, 560, 18, under, 132);
    expect(columns).toBe(3);
    expect(2 * (size + under()) + 18).toBeLessThanOrEqual(560);
  });
  it('fills the width and scrolls once they would be too small to tap', () => {
    const { columns, size } = squares(400, 335, 460, 14, under, 100);
    expect(columns).toBe(3);
    expect(columns * size + (columns - 1) * 14).toBeCloseTo(335);
    expect(squares(1, 60, 20, 14, under, 100).columns).toBe(1);
  });
});

describe('undo', () => {
  it('goes back through edits one at a time, and forward again', () => {
    const past = new History<string>();
    past.note('');
    past.note('a');
    expect(past.undo('b')).toBe('a');
    expect(past.undo('a')).toBe('');
    expect(past.undo('')).toBeUndefined();
    expect(past.redo('')).toBe('a');
    expect(past.redo('a')).toBe('b');
    expect(past.redo('b')).toBeUndefined();
  });
  it('takes back a run of typing at once, but not across a pause', () => {
    const past = new History<string>();
    ['', 'h', 'he', 'hel'].forEach((text, i) => past.note(text, true, i * 200));
    past.note('help', true, 5000);
    expect(past.undo('helps')).toBe('help');
    expect(past.undo('help')).toBe('');
  });
  it('forgets what was undone once something new is written', () => {
    const past = new History<string>();
    past.note('');
    expect(past.undo('a')).toBe('');
    past.note('');
    expect(past.redo('b')).toBeUndefined();
  });
});

describe('preferences', () => {
  it('ignore anything they can’t use', () => {
    expect(readPrefs('{"rate":9,"gap":5,"choices":"six","shuffle":true,"places":{"a":4,"b":"x"}}')).toMatchObject({ rate: 1, gap: 5, choices: 6, shuffle: true, places: { a: 4 } });
    expect(readPrefs('{"repeats":2.5,"across":9,"saved":-4,"onward":"no","quick":true,"answers":"sounds","language":7,"opened":{"l":"lesson","m":4},"places":null}')).toMatchObject({ repeats: 1, across: 0, saved: 0, onward: true, quick: true, answers: 'pictures', language: '', opened: { l: 'lesson' }, places: {} });
    expect(readPrefs('not json')).toEqual(readPrefs(undefined));
    expect(readPrefs('null')).toEqual(readPrefs(undefined));
  });
});
