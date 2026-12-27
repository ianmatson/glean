import { library } from './library.svelte';
import { lessonPath, libraryPath } from './route.svelte';
import { matcher } from './search';
import { isChecked, type Item, type Language, type Lesson } from './types';

export const SHOWS = [
  { id: '', label: 'Everything' },
  { id: 'bookmarked', label: 'Bookmarked' },
  { id: 'recorded', label: 'Recorded' },
  { id: 'unrecorded', label: 'Not recorded' },
  { id: 'unchecked', label: 'Not checked' },
  { id: 'expressions', label: 'No picture' },
  { id: 'missed', label: 'Often missed' },
] as const;
export type Show = (typeof SHOWS)[number]['id'];

const TESTS: Record<Show, (item: Item) => boolean> = {
  '': () => true,
  bookmarked: (item) => item.flagged,
  recorded: (item) => !!library.mainClip(item),
  unrecorded: (item) => !library.mainClip(item),
  unchecked: (item) => !!item.expression && !isChecked(item),
  expressions: (item) => !library.pictureOf(item),
  missed: (item) => item.missed > item.right,
};

/** A step nobody has told this way yet isn't something to find or practice. */
const real = (item: Item) => item.kind !== 'telling' && (!item.stepId || !!item.expression || !!library.mainClip(item));

/** How an address narrows a library down. A lesson that's gone, or in another language, makes no difference. */
export function filters(languageId: string, query: URLSearchParams): { show?: string; level?: string; lesson?: string; q?: string } {
  const { lesson, ...rest } = Object.fromEntries(query);
  return lesson && library.lesson(lesson)?.languageId === languageId ? { ...rest, lesson } : rest;
}

/** One language's whole library, narrowed down by what's in the address. */
export function find(languageId: string, query: URLSearchParams): Item[] {
  const { show: wanted, level, lesson: only, q = '' } = filters(languageId, query);
  const show = SHOWS.find((entry) => entry.id === wanted)?.id ?? '';
  const lessons = library.lessonsOf(languageId).filter((lesson) => (!level || lesson.level === level) && (!only || lesson.id === only));
  const matches = matcher(q);
  return lessons.flatMap((lesson) => library.itemsOf(lesson.id).filter((item) => real(item) && TESTS[show](item) && matches(item, lesson.title, library.cueOf(item))));
}

/** What an activity works through, and where it goes back to. */
export interface Pool {
  name: string;
  back: string;
  items: Item[];
  /** Those with a recording. */
  heard: Item[];
  language?: Language;
  lesson?: Lesson;
  /** For a routine, which telling. Empty for the first. */
  pass?: string;
}

export function lessonPool(lesson: Lesson, query: URLSearchParams): Pool {
  const pass = lesson.passes?.find((entry) => entry.id === query.get('pass'));
  const everything = query.get('pass') === 'all';
  const cards = library.cardsOf(lesson.id);
  const items = everything || lesson.level === 'stories'
    ? library.itemsOf(lesson.id).filter(real)
    : pass ? cards.flatMap((step) => library.told(step, pass.id) ?? []) : [...cards, ...(lesson.level === 'words' ? library.keptFrom(lesson.id) : [])];
  return { name: pass ? `${lesson.title}, ${pass.name}` : lesson.title, back: lessonPath(lesson.id, undefined, { pass: pass?.id }), items, heard: library.heard(items), language: library.language(lesson.languageId), lesson, pass: pass?.id ?? '' };
}

export function libraryPool(language: Language, query: URLSearchParams): Pool {
  const items = find(language.id, query);
  const at = filters(language.id, query);
  const show = SHOWS.find((entry) => entry.id === at.show);
  return { name: library.lesson(at.lesson ?? '')?.title ?? (show?.id ? show.label : language.name), back: libraryPath(at), items, heard: library.heard(items), language };
}
