import { describe, expect, it } from 'vitest';
import { buildRound, shuffle } from '../../src/lib/quiz';
import type { Item } from '../../src/lib/types';

const item = (id: string, patch: Partial<Item> = {}): Item => ({
  id, lessonId: 'l', order: 0, cue: id, expression: '', note: '', image: null, flagged: false, mainClipId: null, right: 0, missed: 0, createdAt: 1, updatedAt: 1, ...patch,
});
const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => item(id));
const ids = (list: Item[]) => new Set(list.map((entry) => entry.id));

describe('shuffle', () => {
  it('keeps every entry and leaves the original alone', () => {
    const list = [1, 2, 3, 4, 5];
    expect(shuffle(list).toSorted()).toEqual(list);
    expect(list).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('buildRound', () => {
  it('asks each item once, with the answer among distinct choices', () => {
    const round = buildRound(six, ids(six), 4);
    expect(round.map((q) => q.target).toSorted()).toEqual([...ids(six)]);
    for (const { target, choices } of round) {
      expect(choices).toContain(target);
      expect(new Set(choices).size).toBe(4);
    }
  });

  it('does not favour a position for the answer', () => {
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 1000; i++) for (const q of buildRound(six, ids(six), 4)) counts[q.choices.indexOf(q.target)]!++;
    for (const count of counts) expect(count).toBeGreaterThan(1300); // 1500 expected
  });

  it('starts with flagged items, then often-missed ones', () => {
    const items = [...six, item('hard', { flagged: true }), item('shaky', { missed: 3, right: 1 })];
    expect(buildRound(items, ids(items)).slice(0, 2).map((q) => q.target)).toEqual(['hard', 'shaky']);
  });

  it('only asks about items with sound, but offers the others as choices', () => {
    const round = buildRound(six, new Set(['a']), 6);
    expect(round).toHaveLength(1);
    expect(round[0]!.choices).toHaveLength(6);
  });

  it('has nothing to ask when there is only one picture', () => {
    expect(buildRound([item('a')], new Set(['a']))).toEqual([]);
  });
});
