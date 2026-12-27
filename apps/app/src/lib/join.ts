import { deleteDB } from 'idb';
import { gather, merge, sha256 } from './backup';
import { current, find, type Store } from './db';
import { tellingId, type Library } from './library.svelte';
import { prefs, readPrefs } from './prefs.svelte';
import { bringDraft, draftsIn } from './recorder.svelte';
import type { Item, Language, Lesson } from './types';

/** How long to wait for another tab that's already at it. */
const PATIENCE = 20_000;
const JOINED = 'joined';

/**
 * What has come across so far, noted in the library it came from for as long as
 * that's still here. Nothing is brought twice unless it has changed there, so
 * whatever is deleted or settled afterwards stays that way.
 */
interface Joined {
  /** What each thing was like by then. */
  was: Record<string, string>;
  /** Which language each language became. */
  became: Record<string, string>;
  /** Lessons that had independent edits in both libraries on first encounter. */
  copies: string[];
}

async function noted(own: Store): Promise<Joined> {
  const row = await own.one('meta', JOINED);
  try {
    return { was: {}, became: {}, copies: [], ...(JSON.parse(String(row?.value)) as Partial<Joined>) };
  } catch {
    return { was: {}, became: {}, copies: [] };
  }
}

const print = async (...rows: unknown[]) => (await sha256(new TextEncoder().encode(JSON.stringify(rows)))).slice(0, 20);
const latest = ({ lessons }: Library) => lessons.reduce((last, lesson) => (lesson.updatedAt > last.updatedAt ? lesson : last), lessons[0]!)?.languageId;

/** Only infer identity from a name if it points to just one language on each side. */
function uniqueNames(languages: Language[]) {
  const names = new Map<string, string | null>();
  for (const { id, name, sample } of languages) {
    if (sample) continue;
    const key = name.trim().toLowerCase();
    names.set(key, names.has(key) ? null : id);
  }
  return names;
}

// Restoring an earlier backup before claiming can leave the same ids on both
// sides. A more recent practice answer says nothing about which text to keep.
const heading = ({ languageId, title, level, about, speaker, passes }: Lesson) => JSON.stringify([languageId, title, level, about, speaker, passes ?? []]);
const evidence = ({ cue, expression, note, checked, image, kind, lines, stepId, passId, origin }: Item) =>
  JSON.stringify([cue, expression, note, checked, image, kind, lines, stepId, passId, origin]);

function differs(library: Library, lesson: Lesson, items: Item[]) {
  const existing = library.lesson(lesson.id);
  if (existing && heading(existing) !== heading(lesson)) return true;
  return items.some((item) => {
    const other = library.item(item.id);
    return !!other && (other.lessonId !== lesson.id || evidence(other) !== evidence(item));
  });
}

/** Keep a divergent lesson intact, including links within routines and stories.
 * Derive the same ids on retry even if the first tab stopped before its receipt. */
async function copyIds(lesson: Lesson, items: Item[]) {
  const id = await print('claim', 'lesson', lesson.id);
  const ids = new Map<string, string>();
  for (const item of items) if (!item.stepId) ids.set(item.id, await print('claim', 'item', lesson.id, item.id));
  const itemId = (key: string) => ids.get(key) ?? key;
  for (const item of items) if (item.stepId && item.passId) ids.set(item.id, tellingId(itemId(item.stepId), item.passId));
  return {
    lesson: { ...lesson, id, table: lesson.table.map(itemId) },
    itemId,
    items: items.map((item) => ({
      ...item, lessonId: id, id: itemId(item.id),
      ...(item.stepId && { stepId: itemId(item.stepId) }),
      ...(item.origin && { origin: { ...item.origin, itemId: itemId(item.origin.itemId) } }),
      ...(item.lines && { lines: item.lines.map((line) => ({
        ...line, marks: line.marks.map((mark) => mark.itemId ? { ...mark, itemId: itemId(mark.itemId) } : mark),
      })) }),
    })),
  };
}

/**
 * Brings what an account made on its own in with the library it has taken on.
 * Each lesson goes across whole, the way a restored backup does, so being cut
 * off loses nothing and doing it twice changes nothing. The library it came
 * from is only cleared away once all of it is safe here and nobody has it open.
 * Whatever can't come yet stays there, and is tried again the next time.
 */
export async function join(name: string, library: Library, started: () => void) {
  if (!(await find(name))) return;
  started();
  const locks = globalThis.navigator?.locks;
  if (!locks) return bring(name, library, 'unknown');
  // One tab at a time. While this one has it to itself nobody else can open it, so what's read is all there will be.
  await locks.request(`${name}-join`, { signal: AbortSignal.timeout(PATIENCE) }, () =>
    locks.request(`${name}-open`, { ifAvailable: true }, (free) => bring(name, library, free ? 'closed' : 'open')),
  );
}

async function bring(name: string, library: Library, elsewhere: 'open' | 'closed' | 'unknown') {
  // Another tab may have been at it until just now.
  await Promise.all([library.load(), prefs.load()]);
  const own = await find(name);
  if (!own) return;
  const problems = new Map<string, unknown>();
  try {
    const { languages, lessons, items, clips } = await own.rows();
    const joined = await noted(own);
    /** One thing that can't come yet doesn't hold up the others. */
    const once = async (id: string, as: string, task: () => Promise<unknown>) => {
      if (joined.was[id] === as) return;
      try {
        await task();
      } catch (error) {
        return void problems.set(id, error);
      }
      joined.was[id] = as;
      // Without this note it's only brought again, which changes nothing.
      await own.commit([{ store: 'meta', put: { id: JOINED, value: JSON.stringify(joined) } }]).catch(() => {});
    };

    // On retry, do not treat already transferred rows as new candidates for a match.
    const known = new Set(languages.map(({ id }) => id));
    const incoming = uniqueNames(languages);
    const earlier = uniqueNames(library.languages.filter((entry) => !known.has(entry.id)));
    for (const { id, name } of languages) {
      const key = name.trim().toLowerCase();
      const inferred = incoming.get(key) === id ? earlier.get(key) : null;
      joined.became[id] = library.language(id)?.id ?? library.language(joined.became[id] ?? '')?.id ?? inferred ?? id;
    }

    // Practice goes on the way they like it, from what has just been taken on. No backup has all of this in it yet.
    await once('preferences', '', async () => {
      const { value } = (await own.one('meta', 'preferences')) ?? {};
      const { opened, places, ...ways } = readPrefs(value);
      const { current } = prefs;
      prefs.set({
        ...(value === undefined ? {} : ways), saved: 0,
        opened: { ...current.opened, ...opened }, places: { ...current.places, ...places },
        language: current.language || latest(library) || (joined.became[ways.language] ?? ''),
      });
      await prefs.keep();
    });

    const nothing = { languages: [], lessons: [], items: [], clips: [], media: new Map() };
    for (const language of languages) {
      const itself = joined.became[language.id] === language.id;
      await once(`language:${language.id}`, await print(language), async () => itself && merge(library, { ...nothing, languages: [language] }, true));
    }
    const copies = new Map<string, Awaited<ReturnType<typeof copyIds>>>();
    for (const lesson of lessons) {
      const inside = items.filter((item) => item.lessonId === lesson.id);
      const ids = new Set(inside.map((item) => item.id));
      const heard = clips.filter((clip) => ids.has(clip.itemId));
      const moved = { ...lesson, languageId: joined.became[lesson.languageId] ?? lesson.languageId };
      const key = `lesson:${lesson.id}`;
      if (!joined.was[key] && !joined.copies.includes(lesson.id) && differs(library, moved, inside)) joined.copies.push(lesson.id);
      const copy = joined.copies.includes(lesson.id) ? await copyIds(moved, inside) : null;
      if (copy) copies.set(lesson.id, copy);
      const target = copy?.lesson ?? moved;
      await once(key, await print(lesson, inside, heard), async () => {
        const rows = {
          languages, lessons: [target], items: copy?.items ?? inside,
          clips: copy ? heard.map((clip) => ({ ...clip, itemId: copy.itemId(clip.itemId) })) : heard,
        };
        await merge(library, await gather(rows, target.id, own.one), true);
      });
    }
    // Recordings that were cut off are still waiting to be kept. One that another tab has open may not be over.
    for (const draft of elsewhere === 'open' ? [] : await draftsIn(own, true)) {
      if (problems.has(`lesson:${draft.lessonId}`)) continue;
      const copy = copies.get(draft.lessonId);
      const target = copy ? { ...draft, lessonId: copy.lesson.id, itemId: draft.itemId && copy.itemId(draft.itemId) } : draft;
      await once(`draft:${draft.id}`, String(draft.parts), () => bringDraft(target, own));
    }
    // Only transfer the previous common ancestor after all of this
    // account's rows are here. Enabling uploads for the newly claimed
    // material is a separate choice, even if the old library was syncing.
    if (!problems.size && elsewhere === 'closed' && !(await current().one('meta', 'cloud-device'))) {
      const previous = (await own.metadata('cloud-')).filter(({ id }) => ['cloud-device', 'cloud-base', 'cloud-pending'].includes(id));
      await current().commit(previous.map(put => ({ store: 'meta', put })), true);
    }
  } finally {
    await own.close();
  }
  if (problems.size) throw problems.values().next().value;
  if (elsewhere === 'closed') await clear(name);
}

/** If it can't go now, there's nothing left to bring the next time, and it goes then. */
const clear = (name: string) => new Promise<void>((resolve) => void deleteDB(name, { blocked: () => resolve() }).then(resolve, () => resolve()));
