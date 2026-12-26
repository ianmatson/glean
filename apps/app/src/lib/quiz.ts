import type { Item } from './types';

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

/** Flagged items come first, then ones missed more often than not. */
const difficulty = (item: Item) => (item.flagged ? 2 : 0) + (item.missed > item.right ? 1 : 0);

/**
 * One question per item in `askable`, each with shuffled choices drawn from
 * the whole lesson. Returns nothing when there is no real choice to make.
 */
export function buildRound(items: readonly Item[], askable: ReadonlySet<string>, size = 4, random: Random = Math.random): Question[] {
  if (items.length < 2) return [];
  return shuffle(items.filter((item) => askable.has(item.id)), random)
    .sort((a, b) => difficulty(b) - difficulty(a))
    .map((item) => {
      const others = shuffle(items.filter((other) => other.id !== item.id), random).slice(0, size - 1);
      return { target: item.id, choices: shuffle([item, ...others], random).map((choice) => choice.id) };
    });
}
