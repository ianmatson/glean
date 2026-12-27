import type { Item } from './types.ts';

export interface DraftEntry {
  cue: string;
  expression: string;
  note: string;
}

export interface Draft {
  id: string;
  title: string;
  language: string;
  level: 'words' | 'routines';
  entries: DraftEntry[];
  createdAt: number;
  expiresAt: number;
}

export type Destination = { languageId: string } | { newLanguage: string };

// A distinctive accent or glottal stop can be the whole difference between
// two words. Keep those distinctions even when the library search ignores them.
const key = (text: string) => text.trim().replace(/\s+/gu, ' ').toLowerCase().normalize('NFC');

/** Compare each side separately, only against the selected language and earlier rows. */
export function overlaps(entries: readonly DraftEntry[], items: readonly Item[]): boolean[] {
  const cues = new Set<string>();
  const expressions = new Set<string>();
  const visit = (entry: DraftEntry) => {
    const cue = key(entry.cue);
    const expression = key(entry.expression);
    const seen = cues.has(cue) || expressions.has(expression);
    if (cue) cues.add(cue);
    if (expression) expressions.add(expression);
    return seen;
  };
  for (const item of items) if (item.kind !== 'telling') visit(item);
  return entries.map(visit);
}

function field(value: string, max: number, required = false) {
  if (typeof value !== 'string') throw new DOMException('Invalid draft field', 'DataError');
  const text = value.trim();
  if (text.length > max || (required && !text)) throw new DOMException('Invalid draft text', 'DataError');
  return text;
}

/** Snapshot the reviewed fields before waiting for a turn to write. */
export function reviewed({ id, title, level, entries }: Draft, destination: Destination) {
  if (typeof id !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)
    || (level !== 'words' && level !== 'routines') || !Array.isArray(entries) || !entries.length || entries.length > 100) {
    throw new DOMException('Invalid draft', 'DataError');
  }
  const target: Destination = 'newLanguage' in destination
    ? { newLanguage: field(destination.newLanguage, 100, true) }
    : { languageId: destination.languageId };
  return {
    id, level, title: field(title, 100, true), target,
    entries: Array.from(entries, ({ cue, expression, note }) => ({
      cue: field(cue, 200, true), expression: field(expression, 300), note: field(note, 1000),
    })),
  };
}
