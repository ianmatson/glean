import type { Line, Mark } from './types.ts';

// Everything here is plain data in, plain data out. The editor keeps the screen.

const id = () => crypto.randomUUID();
export const newLine = (text = '', at: number | null = null): Line => ({ id: id(), at, text, checkedAt: null, marks: [] });

const WORD = /[\p{L}\p{M}\p{N}\p{Sk}\p{Lm}'’‘ʼ`-]/u;

/**
 * Carries marks across an edit by finding the one stretch of text that changed.
 * Marks before it stay, marks after it shift, and a mark it touches grows or
 * shrinks with it. A mark whose text is gone goes too.
 */
export function rebase(marks: readonly Mark[], before: string, after: string): Mark[] {
  if (before === after) return [...marks];
  let start = 0;
  const shortest = Math.min(before.length, after.length);
  while (start < shortest && before[start] === after[start]) start++;
  let tail = 0;
  while (tail < shortest - start && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  // Taking out "two " from "one two three" could also be read as taking out
  // "wo t". Prefer the reading that starts where a word does.
  const whole = before.length > after.length ? before : after;
  if (start + tail === shortest) {
    for (let back = 0; back <= start && (back === 0 || whole[start - back] === whole[whole.length - tail - back]); back++) {
      if (start - back > 0 && WORD.test(whole[start - back - 1]!)) continue;
      start -= back;
      tail += back;
      break;
    }
  }
  const end = before.length - tail;
  const shift = after.length - before.length;
  const typed = [...after.slice(start, after.length - tail)];
  // Letters typed right against a marked word are part of that word.
  const letters = (run: string[]) => run.slice(0, run.findIndex((letter) => !WORD.test(letter)) >>> 0).join('').length;
  const out: Mark[] = [];
  for (const mark of marks) {
    let { from, to } = mark;
    if (start >= to) {
      if (start === to) to += letters(typed);
    } else if (end <= from) {
      from += shift - (end === from ? letters(typed.toReversed()) : 0);
      to += shift;
    } else {
      from = Math.min(from, start);
      to = Math.max(start, to >= end ? to + shift : start + (after.length - tail - start));
    }
    if (to > from) out.push({ ...mark, from, to });
  }
  return out;
}

/** Changing what a line says always takes back its check. */
export function editLine(line: Line, text: string): Line {
  if (text === line.text) return line;
  return { ...line, text, marks: rebase(line.marks, line.text, text), checkedAt: null };
}

/** Breaks a line in two at the caret. The new one starts at `at` in the recording. */
export function splitLine(lines: readonly Line[], index: number, caret: number, at: number | null): Line[] {
  const line = lines[index];
  if (!line) return [...lines];
  const head = line.text.slice(0, caret).trimEnd();
  const rest = line.text.slice(caret);
  const skipped = caret + (rest.length - rest.trimStart().length);
  const first: Line = { ...line, text: head, checkedAt: head === line.text ? line.checkedAt : null, marks: line.marks.filter((mark) => mark.from < head.length).map((mark) => ({ ...mark, to: Math.min(mark.to, head.length) })) };
  const second: Line = {
    ...newLine(line.text.slice(skipped), at),
    marks: line.marks.filter((mark) => mark.from >= caret).map((mark) => ({ ...mark, from: Math.max(0, mark.from - skipped), to: mark.to - skipped })),
  };
  return [...lines.slice(0, index), first, second, ...lines.slice(index + 1)];
}

/** Joins a line onto the one before it. Returns where the two met. */
export function joinLine(lines: readonly Line[], index: number): { lines: Line[]; caret: number } {
  const line = lines[index];
  const before = lines[index - 1];
  if (!line || !before) return { lines: [...lines], caret: 0 };
  const gap = before.text && line.text ? ' ' : '';
  const caret = before.text.length;
  const offset = caret + gap.length;
  const joined: Line = {
    ...before,
    at: before.at ?? line.at,
    text: before.text + gap + line.text,
    checkedAt: line.text ? null : before.checkedAt,
    marks: [...before.marks, ...line.marks.map((mark) => ({ ...mark, from: mark.from + offset, to: mark.to + offset }))],
  };
  return { lines: [...lines.slice(0, index - 1), joined, ...lines.slice(index + 1)], caret };
}

const parted = (text: string) => text.split(/\r\n?|\n/).map((part) => part.trim()).filter(Boolean);
/** Something already written, as lines. Only the first can be placed: it begins when the recording does. */
export const linesOf = (text: string): Line[] => parted(text).map((part, i) => newLine(part, i ? null : 0));

/** Pasting several paragraphs makes several lines, not one long one. */
export function pasteLines(lines: readonly Line[], index: number, from: number, to: number, pasted: string): { lines: Line[]; index: number; caret: number } {
  const line = lines[index]!;
  const parts = parted(pasted);
  if (!parts.length) return { lines: [...lines], index, caret: to };
  const first = editLine(line, line.text.slice(0, from) + parts[0]! + (parts.length === 1 ? line.text.slice(to) : ''));
  if (parts.length === 1) return { lines: lines.with(index, first), index, caret: from + parts[0]!.length };
  const after = line.text.slice(to);
  const added = parts.slice(1).map((part, i, all) => newLine(i === all.length - 1 ? part + after : part));
  return { lines: [...lines.slice(0, index), first, ...added, ...lines.slice(index + 1)], index: index + added.length, caret: parts.at(-1)!.length };
}

/** The word the caret is in or beside, for marking without selecting first. Undoing can leave a caret past the end. */
export function wordAt(text: string, caret: number): { from: number; to: number } | null {
  let from = Math.min(caret, text.length);
  let to = from;
  while (from > 0 && WORD.test(charBefore(text, from))) from -= charBefore(text, from).length;
  while (to < text.length && WORD.test(charAt(text, to))) to += charAt(text, to).length;
  return trimmed(text, from, to);
}
const charAt = (text: string, at: number) => String.fromCodePoint(text.codePointAt(at)!);
function charBefore(text: string, at: number) {
  const low = text.charCodeAt(at - 1);
  return low >= 0xdc00 && low <= 0xdfff && at > 1 ? text.slice(at - 2, at) : text[at - 1]!;
}

/** Leaves spaces and punctuation at the edges out of a mark. */
export function trimmed(text: string, from: number, to: number): { from: number; to: number } | null {
  while (from < to && !/[\p{L}\p{N}\p{M}]/u.test(charAt(text, from))) from += charAt(text, from).length;
  while (to > from && !/[\p{L}\p{N}\p{M}]/u.test(charBefore(text, to))) to -= charBefore(text, to).length;
  return to > from ? { from, to } : null;
}

export function addMark(line: Line, from: number, to: number): { line: Line; mark: Mark } | null {
  const range = trimmed(line.text, from, to);
  if (!range) return null;
  const same = line.marks.find((mark) => mark.from === range.from && mark.to === range.to);
  if (same) return { line, mark: same };
  const mark: Mark = { id: id(), ...range };
  // One mark per stretch of text: a new one replaces any unanswered one it overlaps.
  const kept = line.marks.filter((other) => other.itemId || other.to <= range.from || other.from >= range.to);
  if (kept.some((other) => other.to > range.from && other.from < range.to)) return null;
  return { line: { ...line, marks: [...kept, mark].sort((a, b) => a.from - b.from) }, mark };
}

/** The line being spoken at a moment. Lines without a time belong to the one before. */
export function lineAt(lines: readonly Line[], time: number): number {
  let found = -1;
  let best = -1;
  lines.forEach((line, index) => {
    if (line.at !== null && line.at <= time + 0.05 && line.at >= best) [best, found] = [line.at, index];
  });
  return found;
}

/** When a line stops: at the next later moment anyone noted, if there is one. */
export function endOf(lines: readonly Line[], index: number): number | undefined {
  const start = lines[index]?.at;
  if (start === null || start === undefined) return undefined;
  const later = lines.map((line) => line.at).filter((at): at is number => at !== null && at > start + 0.2);
  return later.length ? Math.min(...later) : undefined;
}

export interface Segment {
  text: string;
  mark?: Mark;
}

/** The line cut into marked and unmarked runs, to draw behind the text. */
export function segments(line: Line): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  for (const mark of line.marks.toSorted((a, b) => a.from - b.from)) {
    if (mark.from < at) continue;
    if (mark.from > at) out.push({ text: line.text.slice(at, mark.from) });
    out.push({ text: line.text.slice(mark.from, mark.to), mark });
    at = mark.to;
  }
  if (at < line.text.length) out.push({ text: line.text.slice(at) });
  return out;
}

export const plainText = (lines: readonly Line[] = []) => lines.map((line) => line.text).filter(Boolean).join('\n');
