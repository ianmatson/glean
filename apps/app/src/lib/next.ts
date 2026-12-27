import { library } from './library.svelte';
import { lessonPath } from './route.svelte';
import type { Lesson } from './types';

export interface Next {
  /** On the button. */
  label: string;
  /** Why it's worth doing now. */
  why: string;
  href: string;
}

const count = (amount: number, one: string, many = `${one}s`) => `${amount} ${amount === 1 ? one : many}`;
/** Phrases marked in a story that nobody has explained yet. */
export const toAsk = (lessonId: string) => library.tellingsOf(lessonId).flatMap((telling) => (telling.lines ?? []).flatMap((line) => line.marks.filter((mark) => !mark.itemId || !library.item(mark.itemId))));

/** A suggestion, never a gate: everything else stays a tap away. */
export function nextFor(lesson: Lesson): Next {
  const { items, recorded } = library.progress(lesson.id);
  const page = lessonPath(lesson.id);
  if (lesson.level === 'stories') {
    const tellings = library.tellingsOf(lesson.id);
    if (!tellings.length) return items ? { label: 'Open the story', why: about(lesson), href: page } : { label: 'Record the story', why: 'Nothing recorded yet', href: page };
    const asks = toAsk(lesson.id).length;
    if (asks) return { label: 'Open the story', why: `${count(asks, 'phrase')} to ask about`, href: page };
    if (items > recorded) return { label: 'Record new words', why: `${count(items - recorded, 'word')} kept from the story ${items - recorded === 1 ? 'has' : 'have'} no recording`, href: lessonPath(lesson.id, 'record') };
    if (tellings.some((telling) => !telling.lines?.some((line) => line.text))) return { label: 'Write it down', why: 'The transcript is still empty', href: page };
    return { label: 'Listen again', why: count(tellings.length, 'recording'), href: page };
  }
  if (!items) return { label: lesson.level === 'words' ? 'Add pictures' : 'Add steps', why: 'Nothing here yet', href: page };
  if (!recorded) return lesson.level === 'words' && items > 1
    ? { label: 'Sit down together', why: `${count(items, 'word')} ready for your speaker`, href: lessonPath(lesson.id, 'table') }
    : { label: 'Record', why: `${count(items, lesson.level === 'words' ? 'word' : 'step')} ready for your speaker`, href: lessonPath(lesson.id, 'record') };
  if (recorded < items) return { label: 'Record the rest', why: `${recorded} of ${items} recorded`, href: lessonPath(lesson.id, 'record') };
  return lesson.level === 'words' && recorded > 1
    ? { label: 'Practice', why: `${count(recorded, 'word')} recorded`, href: lessonPath(lesson.id, 'quiz') }
    : { label: 'Review', why: `${count(recorded, lesson.level === 'words' ? 'word' : 'step')} recorded`, href: lessonPath(lesson.id, 'review', { pass: lesson.passes?.length ? 'all' : undefined }) };
}

/** One line about a lesson, for its card. */
export function about(lesson: Lesson): string {
  const { items, recorded } = library.progress(lesson.id);
  const tellings = library.tellingsOf(lesson.id).length;
  if (tellings) return [count(tellings, 'recording'), items && count(items, 'word')].filter(Boolean).join(', ');
  if (!items) return lesson.level === 'stories' ? 'Nothing recorded yet' : 'Nothing added yet';
  const what = lesson.level === 'words' ? 'word' : lesson.level === 'routines' ? 'step' : 'part';
  return recorded === items ? `${count(items, what)}, all recorded` : recorded ? `${count(items, what)}, ${recorded} recorded` : `${count(items, what)}, none recorded`;
}
