import { commit, readOne } from './db';

/** How someone likes to practice, kept on this device. */
export interface Prefs {
  /** Playback speed. */
  rate: number;
  /** Seconds left to say it back, in Listen. */
  gap: number;
  /** Times each sound plays, in Listen. */
  repeats: number;
  shuffle: boolean;
  /** Show what's written while listening. */
  words: boolean;
  /** Go on by itself at the end of a recording, in Review. */
  onward: boolean;
  /** Go on by itself once something is recorded. */
  quick: boolean;
  /** Start again at the end, in Listen. */
  around: boolean;
  choices: number;
  answers: 'pictures' | 'words';
  /** The language last opened. */
  language: string;
  /** The lesson last opened in each language. */
  opened: Record<string, string>;
  /** Pictures in a row on the table. Zero fits them all. */
  across: number;
  /** Where each story recording was left, in seconds. */
  places: Record<string, number>;
  /** When a whole backup was last saved from this device. */
  saved: number;
}

const DEFAULTS: Prefs = { rate: 1, gap: 3, repeats: 1, shuffle: false, words: true, onward: true, quick: false, around: false, choices: 6, answers: 'pictures', language: '', opened: {}, across: 0, places: {}, saved: 0 };
export const RATES = [0.5, 0.75, 1, 1.25, 1.5];
const PLACES = 60;

/** Anything unexpected falls back to the default rather than breaking a screen. */
export function readPrefs(saved: unknown): Prefs {
  const out = { ...DEFAULTS, places: {} as Record<string, number>, opened: {} as Record<string, string> };
  let row: Record<string, unknown>;
  try {
    row = JSON.parse(String(saved)) as Record<string, unknown>;
  } catch {
    return out;
  }
  if (!row || typeof row !== 'object') return out;
  const within = (key: 'rate' | 'gap' | 'repeats' | 'choices' | 'across' | 'saved', low: number, high: number, whole = false) => {
    const value = row[key];
    if (typeof value === 'number' && value >= low && value <= high && (!whole || Number.isInteger(value))) out[key] = value;
  };
  within('rate', 0.5, 1.5);
  within('gap', 0, 20);
  within('repeats', 1, 5, true);
  within('choices', 2, 6, true);
  within('across', 0, 6, true);
  within('saved', 0, Infinity);
  for (const key of ['shuffle', 'words', 'onward', 'quick', 'around'] as const) if (typeof row[key] === 'boolean') out[key] = row[key];
  if (row.answers === 'words') out.answers = 'words';
  if (typeof row.language === 'string') out.language = row.language;
  for (const [id, lesson] of Object.entries((row.opened ?? {}) as object)) if (typeof lesson === 'string') out.opened[id] = lesson;
  for (const [id, at] of Object.entries((row.places ?? {}) as object)) if (typeof at === 'number' && at > 0) out.places[id] = at;
  return out;
}

class Preferences {
  current = $state(readPrefs(undefined));
  #timer: ReturnType<typeof setTimeout> | undefined;

  async load() {
    this.current = readPrefs((await readOne('meta', 'preferences'))?.value);
  }

  set(patch: Partial<Prefs>) {
    Object.assign(this.current, patch);
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.save(), 250);
  }

  /** Remembers a place in a long recording, for the ones opened most recently. */
  leave(tellingId: string, seconds: number) {
    const { [tellingId]: _, ...others } = this.current.places;
    const kept = Object.entries(others).slice(-PLACES);
    this.set({ places: Object.fromEntries(seconds > 1 ? [...kept, [tellingId, Math.round(seconds * 10) / 10]] : kept) });
  }

  /** A setting that can't be saved is no reason to interrupt anyone. */
  save = () => this.keep().catch(() => {});

  /** The same, for when it matters that it was. */
  async keep() {
    clearTimeout(this.#timer);
    await commit([{ store: 'meta', put: { id: 'preferences', value: JSON.stringify(this.current) } }]);
  }
}

export const prefs = new Preferences();
