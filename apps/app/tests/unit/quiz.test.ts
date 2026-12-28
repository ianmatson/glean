import { describe, expect, it } from 'vitest';
import { buildRound, shuffle } from '../../src/lib/quiz';
import type { Item } from '../../src/lib/types';

const item = (id: string, patch: Partial<Item> = {}): Item => ({
  id, lessonId: 'l', order: 0, cue: id, expression: '', note: '', image: null, flagged: false, mainClipId: null, right: 0, missed: 0, createdAt: 1, updatedAt: 1, ...patch,
});
const look = (entry: Item) => entry.cue;
const list = (count: number) => Array.from({ length: count }, (_, i) => item(`i${i}`));
const eight = list(8);
function seededDraw() {
  let seed = 7;
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

describe('shuffle', () => {
  it('keeps every entry and leaves the original alone', () => {
    const numbers = [1, 2, 3, 4, 5];
    expect(shuffle(numbers, () => 0).toSorted()).toEqual([1, 2, 3, 4, 5]);
    expect(numbers).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('buildRound', () => {
  it('asks each item once, with the answer among six different choices', () => {
    const round = buildRound({ ask: eight, offer: eight, look });
    expect(round.map((q) => q.target).toSorted()).toEqual(eight.map((entry) => entry.id).toSorted());
    for (const { target, choices } of round) {
      expect(choices).toContain(target);
      expect(new Set(choices).size).toBe(6);
    }
  });

  it('can put the answer in every position and draw distractors from the whole lesson', () => {
    // A fixed sequence catches off-by-one errors without a statistical pass/fail threshold.
    const random = seededDraw();
    const places = new Set<number>();
    const wrong = new Set<string>();
    for (let i = 0; i < 32; i++) {
      const round = buildRound({ ask: [eight[0]!], offer: eight, look }, random);
      expect(round.map(q => q.target)).toEqual([eight[0]!.id]);
      const { choices, target } = round[0]!;
      places.add(choices.indexOf(target));
      for (const choice of choices) if (choice !== target) wrong.add(choice);
    }
    expect(places).toEqual(new Set([0, 1, 2, 3, 4, 5]));
    expect(wrong).toEqual(new Set(eight.slice(1).map((entry) => entry.id)));
  });

  it('starts with bookmarked items, then often-missed ones, and stops at the limit', () => {
    const items = [...eight, item('hard', { flagged: true }), item('shaky', { missed: 3, right: 1 })];
    expect(buildRound({ ask: items, offer: items, look, most: 2 }).map((q) => q.target)).toEqual(['hard', 'shaky']);
  });

  it('offers fewer choices in a small lesson and none when there is nothing to tell apart', () => {
    expect(buildRound({ ask: list(2), offer: list(2), look })[0]!.choices).toHaveLength(2);
    expect(buildRound({ ask: list(1), offer: list(1), look })).toEqual([]);
  });

  it('never shows two answers that look the same, or a second right one', () => {
    const items = [item('a', { cue: 'Cup' }), item('b', { cue: 'Cup' }), item('c', { cue: 'Pot', expression: 'Kom' }), item('d', { cue: 'Bowl', expression: 'kom' }), item('e', { cue: '' })];
    const round = buildRound({ ask: items, offer: items, look });
    expect(round.map(q => q.target).toSorted()).toEqual(['a', 'b', 'c', 'd']);
    for (const { target, choices } of round) {
      expect(choices.includes('a') && choices.includes('b')).toBe(false);
      expect((target === 'c' && choices.includes('d')) || (target === 'd' && choices.includes('c'))).toBe(false);
      expect(choices).not.toContain('e');
    }
  });

  it('never offers a second thing by the same name', () => {
    const named = (id: string, cue: string, expression = ''): Item => ({ ...item(id), cue, expression });
    const set = [named('a', 'Cup', 'kikombe'), named('b', 'cup '), named('c', 'Mug', 'Kikombe'), named('d', 'Door', 'mlango')];
    const [first] = buildRound({ ask: set.slice(0, 1), offer: set, look: (entry) => entry.id });
    expect(first!.choices.toSorted()).toEqual(['a', 'd']);
  });

  it('does not reshuffle a large library for every question in a short round', () => {
    const many = list(5000);
    let draws = 0;
    const draw = seededDraw();
    const random = () => { draws++; return draw(); };
    const round = buildRound({ ask: many, offer: many, look, most: 20 }, random);
    expect(round).toHaveLength(20);
    expect(draws).toBeLessThan(3 * many.length);
  });
});
