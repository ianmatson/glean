import { schedule } from './interval';
import { library, newId } from './library.svelte';
import { mergeAttempts } from './recall-history';
import type { Attempt, Item } from './types';

export type Direction = Attempt['direction'];
export type Grade = Attempt['grade'];
export interface Prompt {
  id: string;
  direction: Direction;
  revision: string;
  fresh: boolean;
  /** The last answer on either side when the card was dealt. */
  previous?: string;
}

const ROUND = 10;
const SEPARATION = 12 * 60 * 60_000;

// Non-security fingerprint of the two sides. Exclude incidental changes
// (bookmarks, notes, ordering, quiz totals, checks). Keep spellings distinct.
function revision(item: Item) {
  const cue = library.cueOf(item).trim();
  const picture = library.pictureOf(item);
  const expression = item.expression.trim();
  const take = library.mainClip(item);
  if (item.kind === 'telling' || !(picture || cue) || !(take || expression)) return;
  const key = JSON.stringify([cue, picture?.kind === 'asset' ? picture.path : picture?.id, expression, take?.id]);
  let left = 0x811c9dc5, right = 0x9e3779b9;
  for (let i = 0; i < key.length; i++) {
    left = Math.imul(left ^ key.charCodeAt(i), 0x01000193);
    right = Math.imul(right ^ key.charCodeAt(i), 0x85ebca6b);
  }
  return (left >>> 0).toString(16).padStart(8, '0') + (right >>> 0).toString(16).padStart(8, '0');
}

function latest(item: Item, version: string, direction?: Direction) {
  return item.recall?.findLast(row => row.revision === version && (!direction || row.direction === direction));
}

interface Candidate {
  item: Item;
  version: string;
  direction?: Direction;
  previous?: string;
  due: number;
}

/** One slot per word. Bury its reverse after seeing the answer, and learn
 * the missed side before turning the pair around. */
function candidate(item: Item): Candidate | undefined {
  const version = revision(item);
  if (!version) return;
  const last = latest(item, version);
  if (!last) return { item, version, due: 0 };
  const reverse = last.direction === 'listen' ? 'say' : 'listen';
  const other = latest(item, version, reverse);
  const oppositeDue = Math.max(last.at + SEPARATION, other?.due ?? 0);
  const flip = last.grade !== 'again' && oppositeDue <= last.due;
  return {
    item, version, previous: last.id,
    direction: flip ? reverse : last.direction, due: flip ? oppositeDue : last.due,
  };
}

const priority = (item: Item) => Number(item.flagged) * 2 + Number(item.missed > item.right);

/** Call with the current language, lesson or filtered library. No rollover
 * job, timezone boundary or server clock is needed to make cards available. */
export function plan(items: readonly Item[], now = Date.now()) {
  const ready: Candidate[] = [];
  let due = 0, fresh = 0, next: number | null = null;
  for (const item of items) {
    const pick = candidate(item);
    if (!pick) continue;
    if (pick.due > now) {
      if (next === null || pick.due < next) next = pick.due;
      continue;
    }
    if (pick.direction) due++;
    else fresh++;
    ready.push(pick);
  }
  // Stable within an opening. Mix lessons instead of rehearsing table order.
  ready.sort((a, b) => Number(!a.direction) - Number(!b.direction)
    || a.due - b.due || priority(b.item) - priority(a.item)
    || (a.version < b.version ? -1 : a.version > b.version ? 1 : 0));
  const queue: Prompt[] = [];
  const steps = new Set<string>();
  let firstSide: Direction = 'listen';
  for (const { item, version, direction, previous } of ready) {
    // A step and another telling can give away each other's answers.
    const stem = item.stepId ?? item.id;
    if (steps.has(stem)) continue;
    steps.add(stem);
    queue.push({ id: item.id, revision: version, fresh: !direction, direction: direction ?? firstSide, previous });
    if (!direction) firstSide = firstSide === 'listen' ? 'say' : 'listen';
    if (queue.length === ROUND) break;
  }
  return { due, fresh, next, queue };
}

/** Reject stale grades after a sync, deletion, correction or a second tap. */
export function valid(prompt: Prompt) {
  const item = library.item(prompt.id);
  return !!item && revision(item) === prompt.revision && latest(item, prompt.revision)?.id === prompt.previous;
}

export function intervals(prompt: Prompt, now = Date.now()): Record<Grade, number> {
  const item = library.item(prompt.id);
  const last = item && latest(item, prompt.revision, prompt.direction);
  const at = Math.max(now, last?.at ?? 0);
  const delay = (choice: Grade) => schedule(last, choice, at).due - at;
  return { again: delay('again'), hard: delay('hard'), good: delay('good') };
}

export function retry(prompt: Prompt): Prompt | undefined {
  const item = library.item(prompt.id);
  if (!item || revision(item) !== prompt.revision) return;
  const last = latest(item, prompt.revision);
  if (last?.grade === 'again' && last.direction === prompt.direction && last.id !== prompt.previous) {
    return { ...prompt, fresh: false, previous: last.id };
  }
}

export async function grade(prompt: Prompt, grade: Grade): Promise<boolean> {
  let saved = false;
  await library.write(() => {
    if (!valid(prompt)) return [];
    const item = library.item(prompt.id)!;
    const { direction, revision } = prompt;
    const last = latest(item, revision, direction);
    const at = Math.max(Date.now(), (last?.at ?? 0) + 1);
    const attempt: Attempt = { id: newId(), direction, revision, grade, at, ...schedule(last, grade, at) };
    saved = true;
    // Don't advance the content timestamp. Restoring a newer practice log
    // must never replace a spelling, speaker check or preferred recording.
    return [{ store: 'items', put: { ...item, recall: mergeAttempts(item.recall, [attempt]) } }];
  }, false, true);
  return saved;
}
