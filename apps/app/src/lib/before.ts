import { FIRST, find } from './db';
import { draftsIn } from './recorder.svelte';
import { sampleChanges } from './sample';
import type { Item } from './types';

/** Just enough for someone to know whether it's theirs, without showing what's in it. */
export interface Before {
  lessons: number;
  recordings: number;
  /** When something in it last changed. */
  at: number;
}

/** What someone decides about an item. How practice went isn't part of it. */
const made = ({ cue, expression, note, flagged, image, mainClipId, checked = null }: Item) => JSON.stringify([cue, expression, note, flagged, image, mainClipId, checked]);

/**
 * What was made on this device before there were accounts. Having looked at the
 * sample, or practiced with it, is nothing to ask anyone about.
 */
export async function before(): Promise<Before | null> {
  const library = await find(FIRST);
  if (!library) return null;
  try {
    const [{ lessons, items, clips }, drafts] = await Promise.all([library.rows(), draftsIn(library)]);
    const supplied = new Map(sampleChanges().flatMap((change) => (change.store === 'items' && 'put' in change ? [[change.put.id, made(change.put)]] : [])));
    const own = {
      lessons: lessons.filter((lesson) => !lesson.sample),
      items: items.filter((item) => supplied.get(item.id) !== made(item)),
      clips: clips.filter((clip) => clip.media.kind === 'blob'),
    };
    const times = [...[...own.lessons, ...own.items, ...own.clips].map((row) => row.updatedAt), ...drafts.map((draft) => draft.at)];
    if (!times.length) return null;
    return { lessons: own.lessons.length, recordings: own.clips.length + drafts.length, at: times.reduce((last, at) => Math.max(last, at)) };
  } finally {
    await library.close();
  }
}

export const many = (count: number, one: string) => `${count.toLocaleString()} ${one}${count === 1 ? '' : 's'}`;
const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });
/** Says how much there is, and nothing of what's in it. */
export function describe({ lessons, recordings, at }: Before) {
  const what = lessons ? many(lessons, 'lesson') + (recordings ? ` with ${many(recordings, 'recording')}` : '') : recordings ? `${many(recordings, 'recording')} in the sample lesson` : 'Changes to the sample lesson';
  return { what, when: day.format(at) };
}
