import type { Attempt } from './types.ts';

// Keep the latest memory state even when the first practice dates roll off.
// A long run of misses in one direction must not evict the other direction.
export const HISTORY = 8;
const priority = { again: 2, hard: 1, good: 0 };

/** Merge by attempt ID, including the same answer restored/retried twice.
 * The latest state wins, with the more conservative grade last on a tie.
 * Parallel reviews are both in the log but do not compound the interval. */
export function mergeAttempts(a?: Attempt[], b?: Attempt[]): Attempt[] | undefined {
  if (!a?.length && !b?.length) return undefined;
  const events = new Map<string, Attempt>();
  for (const event of [...(a ?? []), ...(b ?? [])]) {
    const known = events.get(event.id);
    if (!known || compare(known, event) < 0) events.set(event.id, event);
  }
  const left = { listen: HISTORY, say: HISTORY };
  const sorted = [...events.values()].sort(compare).reverse().filter(event => left[event.direction]-- > 0).reverse();
  return a?.length === sorted.length && a.every((event, i) => event === sorted[i]) ? a : sorted;
}

function compare(a: Attempt, b: Attempt) {
  return a.at - b.at || priority[a.grade] - priority[b.grade] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
