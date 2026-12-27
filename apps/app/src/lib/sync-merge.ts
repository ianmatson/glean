import { mergeAttempts } from './recall-history';
import type { Clip, Item, Language, Lesson, Line, MediaRef } from './types';

export type Rows = { languages: Language[]; lessons: Lesson[]; items: Item[]; clips: Clip[] };
type LessonData = { lesson: Lesson; items: Item[]; clips: Clip[] };
type Keyed = { id: string };
const byId = <T extends Keyed>(rows: T[]) => new Map(rows.map((row) => [row.id, row]));
const order = (a: Keyed, b: Keyed) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// Unlike the timestamps of a speaker check, device clocks say nothing about
// whether two edits are the same. Nor does JSON object key order after restore.
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((entry, i) => same(entry, b[i]));
  if (Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
    if (key !== 'createdAt' && key !== 'updatedAt' && !same(left[key], right[key])) return false;
  }
  return true;
}

// Conflict is handled at the lesson boundary. Never combine half a transcript,
// a check on another spelling, or a recording whose parent has disappeared.
const conflict = Symbol('conflict');

function pick<T>(base: T | undefined, local: T, remote: T): T {
  if (same(local, remote) || same(remote, base)) return local;
  if (same(local, base)) return remote;
  throw conflict;
}

function fields<T extends Language | Lesson | Item | Clip>(base: T | undefined, local: T, remote: T, special: Partial<T> = {}): T {
  const result = { ...local, updatedAt: Math.max(local.updatedAt, remote.updatedAt), ...special };
  for (const key of Object.keys({ ...local, ...remote }) as (keyof T)[]) {
    if (key === 'createdAt' || key === 'updatedAt' || Object.hasOwn(special, key)) continue;
    result[key] = pick(base?.[key], local[key], remote[key]);
  }
  for (const key of Object.keys(result) as (keyof T)[]) if (result[key] === undefined) delete result[key];
  return result;
}

/** Independent additions accumulate. Deleting a row wins only against the unchanged row. */
function collection<T extends Keyed>(before: T[], here: T[], there: T[], combine: (old: T | undefined, a: T, b: T) => T): T[] {
  const base = byId(before);
  const local = byId(here);
  const remote = byId(there);
  const rows: T[] = [];
  for (const id of new Set([...local.keys(), ...remote.keys()])) {
    const old = base.get(id);
    const a = local.get(id);
    const b = remote.get(id);
    if (a && b) rows.push(combine(old, a, b));
    else if (!old) rows.push((a ?? b)!);
    else if (!same(old, a ?? b)) throw conflict;
  }
  return rows;
}

// A table can have cards added or taken off independently on both devices.
// Prefer the local layout if both were rearranged.
function table(base: string[], local: string[], remote: string[]) {
  if (same(local, base)) return remote;
  const was = new Set(base);
  const here = new Set(local);
  const there = new Set(remote);
  return [...local.filter((id) => !was.has(id) || there.has(id)), ...remote.filter((id) => !was.has(id) && !here.has(id))];
}

function photos(base?: MediaRef[], local?: MediaRef[], remote?: MediaRef[]) {
  if (!local || !remote || same(local, remote) || same(local, base) || same(remote, base)) return pick(base, local, remote);
  const key = (ref: MediaRef) => ref.kind === 'blob' ? ref.id : ref.path;
  const media = new Map([...local, ...remote].map((ref) => [key(ref), ref]));
  return table((base ?? []).map(key), local.map(key), remote.map(key)).map((id) => media.get(id)!);
}

// A line's wording, mark offsets and check always travel together. If both
// devices changed the sequence of lines, don't guess at a new telling order.
function lines(base?: Line[], local?: Line[], remote?: Line[]) {
  if (!local || !remote || same(local, remote) || same(local, base) || same(remote, base)) return pick(base, local, remote);
  const ids = (list: Line[]) => list.map((row) => row.id);
  const sequence = pick(ids(base ?? []), ids(local), ids(remote));
  const merged = byId(collection(base ?? [], local, remote, pick));
  return sequence.map((id) => merged.get(id)!);
}

function mergeItem(base: Item | undefined, local: Item, remote: Item): Item {
  // Two devices may have practiced the same word the same number of times.
  // Count both deltas. Without a shared base they may have the same backup.
  const total = (key: 'right' | 'missed') => base && local[key] >= base[key] && remote[key] >= base[key]
    ? local[key] + (remote[key] - base[key])
    : Math.max(local[key], remote[key]);
  // Changing the expression clears its old check. If both wrote the same
  // new expression, either can have a fresh check on those exact words.
  const checked = local.checked && remote.checked && local.checked.text === remote.checked.text
    ? local.checked.at >= remote.checked.at ? local.checked : remote.checked
    : local.expression === remote.expression && local.expression !== base?.expression
      ? local.checked ?? remote.checked : pick(base?.checked, local.checked, remote.checked);
  // Recording a take also selects it. Keep both takes and one preference.
  const mainClipId = local.mainClipId === base?.mainClipId ? remote.mainClipId
    : remote.mainClipId === base?.mainClipId ? local.mainClipId : local.mainClipId ?? remote.mainClipId;
  const item = fields(base, local, remote, {
    checked, mainClipId, right: total('right'), missed: total('missed'), lines: lines(base?.lines, local.lines, remote.lines),
    recall: mergeAttempts(local.recall, remote.recall),
  });
  // An old backup may have a stale (and therefore inactive) check of its
  // own. Never create such a pair by taking a check from the other device.
  if (item.checked && item.checked.text !== item.expression
    && ![local, remote].some(row => row.expression === item.expression && same(row.checked, item.checked))) throw conflict;
  return item;
}

function byLesson(rows: Rows) {
  const all = new Map<string, LessonData>();
  const owners = new Map<string, LessonData>();
  for (const lesson of rows.lessons) all.set(lesson.id, { lesson, items: [], clips: [] });
  for (const item of rows.items) {
    const page = all.get(item.lessonId)!;
    page.items.push(item);
    owners.set(item.id, page);
  }
  for (const clip of rows.clips) owners.get(clip.itemId)!.clips.push(clip);
  for (const page of all.values()) {
    page.items.sort(order);
    page.clips.sort(order);
  }
  return all;
}

function mergeLesson(before: LessonData | undefined, here: LessonData, there: LessonData): LessonData {
  const base = before?.lesson;
  const local = here.lesson;
  const remote = there.lesson;
  const items = collection(before?.items ?? [], here.items, there.items, mergeItem);
  const clips = collection(before?.clips ?? [], here.clips, there.clips, fields);
  const passes = local.passes || remote.passes ? collection(base?.passes ?? [], local.passes ?? [], remote.passes ?? [], pick) : undefined;
  const lesson = fields(base, local, remote, {
    photos: photos(base?.photos, local.photos, remote.photos), passes,
    table: table(base?.table ?? [], local.table, remote.table),
  });
  // Keep each half readable by the same validation as a .glean restore.
  if ((lesson.photos?.length ?? 0) > 500 || (passes?.length ?? 0) > 200) throw conflict;
  const cards = byId(items);
  const takes = byId(clips);
  const passIds = new Set(passes?.map((pass) => pass.id));
  if (clips.some((clip) => !cards.has(clip.itemId))) throw conflict;
  lesson.table = lesson.table.filter((id) => cards.has(id));
  for (const item of items) {
    if (item.stepId && (!cards.has(item.stepId) || !passIds.has(item.passId!))) throw conflict;
    if (item.mainClipId && takes.get(item.mainClipId)?.itemId !== item.id) throw conflict;
  }
  return { lesson, items, clips };
}

const fresh = () => crypto.randomUUID();

/** Duplicate the complete remote version. Locally open IDs stay put. The
 * copy owns separate blob keys so deleting either version cannot hurt the other. */
function duplicate({ lesson, items, clips }: LessonData, copies: Map<string, string>): LessonData {
  const lessonId = fresh();
  const passes = new Map(lesson.passes?.map((pass) => [pass.id, fresh()]));
  const cards = new Map<string, string>();
  const takes = new Map(clips.map((clip) => [clip.id, fresh()]));
  const lineIds = new Map(items.flatMap((item) => (item.lines ?? []).map((line) => [line.id, fresh()] as const)));
  for (const item of items) if (!item.stepId) cards.set(item.id, fresh());
  // Another telling has a stable composite ID, just like Library.tellingId.
  for (const item of items) if (item.stepId) cards.set(item.id, `${cards.get(item.stepId)}-${passes.get(item.passId!)}`);
  const media = (ref: MediaRef): MediaRef => {
    if (ref.kind === 'asset') return ref;
    const id = fresh();
    copies.set(id, ref.id);
    return { kind: 'blob', id };
  };
  const suffix = ' (conflict copy)';
  return {
    lesson: {
      ...lesson, id: lessonId, title: lesson.title.length + suffix.length > 100_000 ? lesson.title : lesson.title + suffix,
      table: lesson.table.map((id) => cards.get(id)!),
      ...(lesson.photos && { photos: lesson.photos.map(media) }),
      ...(lesson.passes && { passes: lesson.passes.map((pass) => ({ ...pass, id: passes.get(pass.id)! })) }),
    },
    items: items.map((item) => ({
      ...item, id: cards.get(item.id)!, lessonId, image: item.image && media(item.image), mainClipId: item.mainClipId && takes.get(item.mainClipId)!,
      ...(item.stepId && { stepId: cards.get(item.stepId)!, passId: passes.get(item.passId!)! }),
      ...(item.origin && { origin: { ...item.origin, itemId: cards.get(item.origin.itemId) ?? fresh(), lineId: lineIds.get(item.origin.lineId) ?? fresh() } }),
      ...(item.lines && { lines: item.lines.map((line) => ({
        ...line, id: lineIds.get(line.id)!, marks: line.marks.map((mark) => ({
          ...mark, id: fresh(), ...(mark.itemId && { itemId: cards.get(mark.itemId) ?? fresh() }),
        })),
      })) }),
    })),
    clips: clips.map((clip) => ({ ...clip, id: takes.get(clip.id)!, itemId: cards.get(clip.itemId)!, media: media(clip.media) })),
  };
}

// An imported backup can reuse a key for another owner. The inputs may
// each be valid in isolation, but no key may have two owners after a merge.
function ownership({ lessons, items, clips }: Rows) {
  const local = new Map<string, string>();
  function media(owner: string, ref: MediaRef | null) {
    if (ref?.kind === 'blob') local.set(ref.id, owner);
  }
  for (const row of lessons) for (const photo of row.photos ?? []) media('lesson:' + row.id, photo);
  for (const row of items) media('item:' + row.id, row.image);
  for (const row of clips) media('clip:' + row.id, row.media);
  const cards = byId(items);
  const takes = byId(clips);
  const reused = (owner: string, ref: MediaRef | null) => ref?.kind === 'blob' && local.has(ref.id) && local.get(ref.id) !== owner;
  return (page: LessonData) => page.lesson.photos?.some(ref => reused('lesson:' + page.lesson.id, ref))
    || page.items.some(row => (cards.has(row.id) && cards.get(row.id)!.lessonId !== row.lessonId) || reused('item:' + row.id, row.image))
    || page.clips.some(row => (takes.has(row.id) && takes.get(row.id)!.itemId !== row.itemId) || reused('clip:' + row.id, row.media));
}

/** Three snapshots of one account. Only a shared ID establishes identity. */
export function reconcile(base: Rows, local: Rows, remote: Rows) {
  const rows: Rows = { languages: [], lessons: [], items: [], clips: [] };
  const copies = new Map<string, string>();
  let conflicts = 0;
  const before = byLesson(base);
  const here = byLesson(local);
  const there = byLesson(remote);
  const overlaps = ownership(local);
  const add = (page: LessonData) => {
    rows.lessons.push(page.lesson);
    for (const item of page.items) rows.items.push(item);
    for (const clip of page.clips) rows.clips.push(clip);
  };
  for (const id of new Set([...here.keys(), ...there.keys()])) {
    const old = before.get(id);
    const a = here.get(id);
    const b = there.get(id);
    // A whole lesson deleted on one side survives only if edited on the other.
    if (old && (!a || !b) && same(old, a ?? b)) continue;
    if (!b) {
      add(a!);
      continue;
    }
    try {
      if (overlaps(b)) throw conflict;
      add(a ? mergeLesson(old, a, b) : b);
    } catch (error) {
      if (error !== conflict) throw error;
      if (a) add(a);
      add(duplicate(b, copies));
      conflicts++;
    }
  }

  const needed = new Set(rows.lessons.map((lesson) => lesson.languageId));
  const old = byId(base.languages);
  const mine = byId(local.languages);
  const theirs = byId(remote.languages);
  for (const id of new Set([...mine.keys(), ...theirs.keys()])) {
    const a = mine.get(id);
    const b = theirs.get(id);
    const was = old.get(id);
    // Name changes never fork a language or block unrelated edits to its lessons.
    if (a && b) rows.languages.push(a.name === was?.name ? b : a);
    else if (!was || needed.has(id) || !same(was, a ?? b)) rows.languages.push((a ?? b)!);
  }
  for (const list of Object.values(rows)) list.sort(order);
  return { rows, conflicts, copies };
}
