import { describe, expect, it } from 'vitest';
import { buildRound, shuffle } from '../../src/lib/quiz';
import type { Item } from '../../src/lib/types';

const item = (id: string, patch: Partial<Item> = {}): Item => ({
  id, lessonId: 'l', order: 0, cue: id, expression: '', note: '', image: null, flagged: false, mainClipId: null, right: 0, missed: 0, createdAt: 1, updatedAt: 1, ...patch,
});
const look = (entry: Item) => entry.cue;
const list = (count: number) => Array.from({ length: count }, (_, i) => item(`i${i}`));
const eight = list(8);

describe('shuffle', () => {
  it('keeps every entry and leaves the original alone', () => {
    const numbers = [1, 2, 3, 4, 5];
    expect(shuffle(numbers).toSorted()).toEqual(numbers);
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

  it('does not favour a position for the answer, or any wrong answer over another', () => {
    const places = [0, 0, 0, 0, 0, 0];
    const wrong = new Map<string, number>();
    for (let i = 0; i < 1000; i++) {
      for (const q of buildRound({ ask: eight, offer: eight, look })) {
        places[q.choices.indexOf(q.target)]!++;
        for (const choice of q.choices) if (choice !== q.target) wrong.set(choice, (wrong.get(choice) ?? 0) + 1);
      }
    }
    for (const count of places) expect(count).toBeGreaterThan(1150); // 1333 expected
    for (const count of wrong.values()) expect(count).toBeGreaterThan(4600); // 5000 expected
  });

  it('starts with bookmarked items, then often-missed ones, and stops at the limit', () => {
    const items = [...eight, item('hard', { flagged: true }), item('shaky', { missed: 3, right: 1 })];
    expect(buildRound({ ask: items, offer: items, look, most: 2 }).map((q) => q.target)).toEqual(['hard', 'shaky']);
  });

  it('only asks about items with sound, but offers the others as choices', () => {
    const round = buildRound({ ask: [eight[0]!], offer: eight, look });
    expect(round).toHaveLength(1);
    expect(round[0]!.choices).toHaveLength(6);
  });

  it('offers fewer choices in a small lesson and none when there is nothing to tell apart', () => {
    expect(buildRound({ ask: list(2), offer: list(2), look })[0]!.choices).toHaveLength(2);
    expect(buildRound({ ask: list(1), offer: list(1), look })).toEqual([]);
  });

  it('never shows two answers that look the same, or a second right one', () => {
    const items = [item('a', { cue: 'Cup' }), item('b', { cue: 'Cup' }), item('c', { cue: 'Pot', expression: 'Kom' }), item('d', { cue: 'Bowl', expression: 'kom' }), item('e', { cue: '' })];
    for (let i = 0; i < 50; i++) {
      for (const { target, choices } of buildRound({ ask: items, offer: items, look })) {
        expect(choices.includes('a') && choices.includes('b')).toBe(false);
        expect((target === 'c' && choices.includes('d')) || (target === 'd' && choices.includes('c'))).toBe(false);
        expect(choices).not.toContain('e');
      }
    }
  });

  it('never offers a second thing by the same name', () => {
    const named = (id: string, cue: string, expression = ''): Item => ({ ...item(id), cue, expression });
    const set = [named('a', 'Cup', 'kikombe'), named('b', 'cup '), named('c', 'Mug', 'Kikombe'), named('d', 'Door', 'mlango')];
    const [first] = buildRound({ ask: set.slice(0, 1), offer: set, look: (entry) => entry.id });
    expect(first!.choices.toSorted()).toEqual(['a', 'd']);
  });

  it('is quick for thousands of items', () => {
    const many = list(5000);
    const start = performance.now();
    expect(buildRound({ ask: many, offer: many, look, most: 20 })).toHaveLength(20);
    expect(performance.now() - start).toBeLessThan(250);
  });
});
