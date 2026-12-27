import type { Draft, DraftEntry } from './draft';

/** One suggestion as it stands: what it says now, and whether it's coming along. */
export interface Row extends DraftEntry {
  key: number;
  kept: boolean;
}
/** Where someone is with a draft. `language` is one of theirs, or empty for the one named in `name`. */
export interface Review {
  title: string;
  level: Draft['level'];
  language: string;
  name: string;
  rows: Row[];
}

const KEY = 'glean-review-';

/**
 * A tablet can drop this tab while someone looks something up in their chat.
 * What they've changed waits in the tab's own memory until the draft is dealt with.
 */
export function keepReview({ id, createdAt }: Draft, review: Review) {
  try {
    sessionStorage.setItem(KEY + id, JSON.stringify({ createdAt, review }));
  } catch {
    // Then a reload starts from the draft again.
  }
}

export function reviewOf({ id, createdAt, entries }: Draft): Review | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY + id) ?? 'null') as { createdAt: number; review: Review } | null;
    return kept?.createdAt === createdAt && kept.review.rows.length === entries.length ? kept.review : null;
  } catch {
    return null;
  }
}

/** One draft that's been dealt with, or all of them once someone signs out. */
export function forgetReview(id = '') {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(KEY + id)) sessionStorage.removeItem(key);
  } catch {
    // There was nowhere to keep it either.
  }
}
