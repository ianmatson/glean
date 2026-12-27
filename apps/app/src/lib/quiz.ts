import type { Item } from './types.ts';

export type Random = () => number;

export function shuffle<T>(list: readonly T[], random: Random = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export interface Question {
  target: string;
  choices: string[];
}

export interface Round {
  /** Items with sound, to be asked about. */
  ask: readonly Item[];
  /** Everything that may be offered as an answer. */
  offer: readonly Item[];
  /** What someone would see on an item's card. Two that look alike never appear together. */
  look: (item: Item) => string;
  size?: number;
  most?: number;
}

/** Bookmarks come first, then items missed more often than not. */
const needs = (item: Item) => (item.flagged ? 2 : 0) + (item.missed > item.right ? 1 : 0);
const same = (a: string, b: string) => !!a.trim() && a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
/** Two pictures of the same thing would both be right. */
const twins = (a: Item, b: Item) => same(a.expression, b.expression) || same(a.cue, b.cue);

/**
 * One question per item, each with a handful of different-looking answers.
 * An item is left out when there is nothing to tell it apart from.
 */
export function buildRound({ ask, offer, look, size = 6, most = Infinity }: Round, random: Random = Math.random): Question[] {
  const pool = offer.filter((item) => look(item));
  const targets = shuffle(ask.filter((item) => look(item)), random).sort((a, b) => needs(b) - needs(a));
  const round: Question[] = [];
  for (const target of targets) {
    if (round.length >= most) break;
    const shown = new Set([look(target)]);
    const others: Item[] = [];
    for (const other of draw(pool, random)) {
      if (others.length >= size - 1) break;
      if (other.id === target.id || shown.has(look(other)) || twins(other, target)) continue;
      shown.add(look(other));
      others.push(other);
    }
    if (others.length) round.push({ target: target.id, choices: shuffle([target, ...others], random).map((choice) => choice.id) });
  }
  return round;
}

/** Hands out a list in random order without shuffling all of it for every question. */
function* draw<T>(list: readonly T[], random: Random): Generator<T> {
  const moved = new Map<number, T>();
  for (let left = list.length; left > 0; left--) {
    const at = Math.floor(random() * left);
    yield moved.get(at) ?? list[at]!;
    moved.set(at, moved.get(left - 1) ?? list[left - 1]!);
  }
}
