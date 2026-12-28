import type { Destination } from './draft';
import { report, track } from '../../../../packages/telemetry/browser';
import { errorKind } from '../../../../packages/telemetry/events';
import { preparePicture, soundType } from './files';
import { immerseCopy } from './immerse-copy';
import type { ImmerseEntry } from './immerse-zip';
import { LIMITS, sha256, type Rows } from './library-format';
import type { Library } from './library.svelte';
import type { Item, Language, Level, Line, MediaRef } from './types';

type Take = { number: number; audio?: ImmerseEntry; text?: ImmerseEntry };
type Card = { folder: string; number: number; cue: string; image?: ImmerseEntry; takes: Take[] };

export interface ImmerseLesson {
  id: string;
  title: string;
  level: Level;
  plan: number;
  items: number;
  recordings: number;
  images: number;
  transcripts: number;
  bytes: number;
  missingRecordings: number;
  missingImages: number;
  ambiguous: number;
  cards: Card[];
}

export interface ImmersePreview {
  language: string;
  lessons: ImmerseLesson[];
  ignoredFiles: number;
  duplicateFiles: number;
}

export type ImmersePlan = Rows & {
  existingLanguage: boolean;
  media: { id: string; itemId: string; read: () => Promise<Blob> }[];
};

const levels = ['words', 'routines', 'stories'] as const;
const invalid = () => new DOMException('Invalid Immerse export', 'DataError');
const key = async (source: string) => (await sha256(new TextEncoder().encode(source))).slice(0, 32);
const numbered = /^(\d{1,6}) -\s?(.*)$/;
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

interface Folder {
  level: Level;
  plan: number;
  number: number;
  title: string;
  cards: Map<string, Map<string, ImmerseEntry[]>>;
}

// A ZIP can name the same picture several times. Only collapse files whose
// bytes match, and never guess between conflicting versions of the same take.
async function unique(entries: ImmerseEntry[], signal?: AbortSignal) {
  const first = entries[0]!;
  if (entries.length === 1) return first;
  if (entries.some(e => e.size !== first.size || e.crc !== first.crc)) return;
  const digest = await sha256(await first.read(signal));
  for (const file of entries.slice(1)) if (await sha256(await file.read(signal)) !== digest) return;
  return first;
}

/** Read only the directory and duplicate candidates before asking for a destination. */
export async function inspectImmerse(file: Blob, signal?: AbortSignal): Promise<ImmersePreview> {
  track('immerse_preview_started');
  try {
    const { immerseEntries } = await import('./immerse-zip');
    const entries = await immerseEntries(file, signal);
    const preview: ImmersePreview = { language: '', lessons: [], ignoredFiles: 0, duplicateFiles: 0 };
    const folders = new Map<string, Folder>();
    let root: string | undefined;
    let textSize = 0;
    for (const entry of entries) {
      const parts = entry.path.split('/');
      const name = parts.pop()!;
      const card = parts.pop()!;
      const lesson = parts.pop()!;
      const plan = /^Plan (\d{1,6})$/.exec(parts.pop() ?? '');
      const level = /^Level ([123])$/.exec(parts.pop() ?? '');
      const title = numbered.exec(lesson);
      const image = /^image\.(jpe?g|png|webp|gif)$/i.test(name);
      const take = /^(\d{1,6})\.(m4a|wav|mp3|aac|ogg|opus|webm|flac|lrc)$/i.exec(name);
      if (!plan || !level || !title || !numbered.test(card) || !(image || take) || !entry.size || parts.includes('__MACOSX')) {
        preview.ignoredFiles++;
        continue;
      }
      const path = parts.join('/');
      if (root !== undefined && root !== path) throw invalid(); // don't mix different languages
      root = path;
      const slot = image ? 'image' : Number(take![1]) + (take![2]!.toLowerCase() === 'lrc' ? ':text' : ':audio');
      if (slot.endsWith(':text') && (entry.size > 400_000 || (textSize += entry.size) > LIMITS.library)) throw invalid();
      // Numbers alone are not unique. The export can have several differently
      // named lessons or steps with the same number within one plan.
      const source = JSON.stringify([level[1], Number(plan[1]), lesson]);
      let folder = folders.get(source);
      if (!folder) {
        folder = { level: levels[Number(level[1]) - 1]!, plan: Number(plan[1]), number: Number(title[1]),
          title: title[2]!.trim() || immerseCopy.untitled(Number(plan[1]), Number(title[1])), cards: new Map() };
        folders.set(source, folder);
      }
      let files = folder.cards.get(card);
      if (!files) folder.cards.set(card, files = new Map());
      const group = files.get(slot);
      if (group) group.push(entry);
      else files.set(slot, [entry]);
    }
    const language = root?.split('/').at(-1)?.trim() ?? '';
    preview.language = /^unknown$/i.test(language) ? '' : language;
    const ordered = [...folders].sort(([a, x], [b, y]) => levels.indexOf(x.level) - levels.indexOf(y.level)
      || x.plan - y.plan || x.number - y.number || compare(a, b));
    for (const [source, folder] of ordered) {
      signal?.throwIfAborted();
      const lesson: ImmerseLesson = {
        id: await key(source), title: folder.title, level: folder.level, plan: folder.plan,
        items: 0, recordings: 0, images: 0, transcripts: 0, bytes: 0, missingRecordings: 0, missingImages: 0, ambiguous: 0, cards: [],
      };
      for (const [name, files] of folder.cards) {
        const [, n, cue] = numbered.exec(name)!;
        const card: Card = { folder: name, number: Number(n), cue: cue!.trim(), takes: [] };
        const takes = new Map<number, Take>();
        for (const [slot, candidates] of files) {
          const found = await unique(candidates, signal);
          if (!found) {
            lesson.ambiguous += candidates.length;
            continue;
          }
          preview.duplicateFiles += candidates.length - 1;
          lesson.bytes += found.size;
          if (slot === 'image') {
            card.image = found;
            lesson.images++;
          } else {
            const number = Number(slot.split(':')[0]);
            const take = takes.get(number) ?? { number };
            if (slot.endsWith(':text')) {
              take.text = found;
              lesson.transcripts++;
            } else {
              take.audio = found;
              lesson.recordings++;
            }
            takes.set(number, take);
          }
        }
        card.takes = [...takes.values()].sort((a, b) => a.number - b.number);
        if (!card.takes.length && !card.image && !card.cue) continue;
        if (!card.takes.some(t => t.audio)) lesson.missingRecordings++;
        if (!card.image) lesson.missingImages++;
        lesson.cards.push(card);
      }
      lesson.cards.sort((a, b) => a.number - b.number || compare(a.folder, b.folder));
      lesson.items = lesson.cards.length;
      if (lesson.items) preview.lessons.push(lesson);
      else preview.ignoredFiles += lesson.ambiguous;
    }
    if (!preview.lessons.length) throw invalid();
    track('immerse_preview_ready', { lessons: preview.lessons.length });
    return preview;
  } catch (error) {
    if (signal?.aborted) track('immerse_import_cancelled', { stage: 'preview' });
    else {
      track('immerse_import_failed', { stage: 'preview', error: errorKind(error) });
      if (!(error instanceof DOMException && error.name === 'DataError')) report('preview', error);
    }
    signal?.throwIfAborted();
    throw invalid();
  }
}

export function alreadyImported(library: Library, lesson: ImmerseLesson, languageId: string) {
  return library.lessons.some(row => row.languageId === languageId && row.id.startsWith('imm-' + lesson.id + '-'));
}

async function transcript(take: Take, signal?: AbortSignal): Promise<Line[]> {
  if (!take.text) return [];
  const source = new TextDecoder('utf-8', { fatal: true }).decode(await take.text.read(signal));
  const lines: Line[] = [];
  for (const line of source.split(/\r\n?|\n/)) {
    const tag = /^\[(\d+):([0-5]\d)(?:\.(\d{1,3}))?\]/.exec(line);
    const text = line.slice(tag?.[0].length ?? 0).trim();
    if (!text) continue;
    const at = tag ? Number(tag[1]) * 60 + Number(tag[2]) + Number('0.' + (tag[3] ?? 0)) : null;
    lines.push({ id: 'line-' + lines.length, at, text, marks: [], checkedAt: null });
  }
  return lines;
}

async function picture(entry: ImmerseEntry, signal?: AbortSignal) {
  const data = await entry.read(signal);
  signal?.throwIfAborted();
  const header = String.fromCharCode(...data.subarray(0, 12));
  // A GIF can demonstrate an action. Redrawing it would discard every frame but one.
  if (/^GIF8[79]a/.test(header)) return new Blob([data], { type: 'image/gif' });
  // Some .png files in Immerse are JPEGs. Let the image decoder identify them.
  return preparePicture(new Blob([data]));
}

async function recording(entry: ImmerseEntry, signal?: AbortSignal) {
  return new Blob([await entry.read(signal)], { type: soundType({ name: entry.path, type: '' }) });
}

const words = (lines: Line[]) => lines.map(line => line.text).join('\n');

/** No media is loaded into the plan. Save reads a single file at a time. */
export async function planImmerse(preview: ImmersePreview, destination: Language, existingLanguage: boolean,
  selected: string[], signal?: AbortSignal): Promise<ImmersePlan> {
  const include = new Set(selected);
  const namespace = await key(destination.id);
  const out: ImmersePlan = { languages: [destination], existingLanguage, lessons: [], items: [], clips: [], media: [] };
  const now = Date.now();
  for (const [position, lesson] of preview.lessons.entries()) {
    if (!include.has(lesson.id)) continue;
    signal?.throwIfAborted();
    const lessonId = 'imm-' + lesson.id + '-' + namespace;
    // Glean lists recent lessons first. The ZIP directory is in arbitrary order.
    const createdAt = now - position;
    const stamp = { createdAt, updatedAt: createdAt };
    out.lessons.push({ ...stamp, id: lessonId, languageId: destination.id, level: lesson.level, title: lesson.title,
      sample: false, table: [] });
    let order = 0;
    for (const card of lesson.cards) {
      signal?.throwIfAborted();
      const story = lesson.level === 'stories';
      // Each story recording owns its own timed lines. Vocabulary and routine
      // items have several takes but exactly one primary expression.
      const groups = story && card.takes.length ? card.takes.map(t => [t]) : [card.takes];
      for (const [index, takes] of groups.entries()) {
        const id = lessonId + '-' + await key(JSON.stringify([card.folder, story ? takes[0]?.number : null]));
        const item: Item = { ...stamp, id, lessonId, order: order++, cue: card.cue || (story ? lesson.title : ''),
          expression: '', note: '', image: null, flagged: false, mainClipId: null, right: 0, missed: 0 };
        const attach = (suffix: string, read: () => Promise<Blob>): MediaRef => {
          const ref = { kind: 'blob', id: id + '-' + suffix } as const;
          out.media.push({ id: ref.id, itemId: id, read });
          return ref;
        };
        const image = card.image;
        if (image && !index) item.image = attach('image', () => picture(image, signal));
        const primary = takes.find(t => t.audio) ?? takes[0];
        const notes: string[] = [];
        for (const take of takes) {
          signal?.throwIfAborted();
          const lines = await transcript(take, signal);
          if (story) {
            item.kind = 'telling';
            item.lines = lines;
          } else if (primary === take) {
            item.expression = words(lines);
          } else if (lines.length) {
            notes.push('[' + String(take.number).padStart(2, '0') + '] ' + words(lines));
          }
          const audio = take.audio;
          if (!audio) continue;
          const clipId = id + '-take-' + take.number;
          out.clips.push({ ...stamp, id: clipId, itemId: id, media: attach('sound-' + take.number, () => recording(audio, signal)),
            source: 'imported', seconds: null });
          if (take === primary) item.mainClipId = clipId;
        }
        item.note = notes.join('\n');
        out.items.push(item);
      }
    }
  }
  if (!out.lessons.length || out.lessons.length !== include.size) throw invalid();
  return out;
}

let attempts = 0;

export async function importImmerse(library: Library, accountId: string, preview: ImmersePreview, destination: Destination,
  selected: string[], signal?: AbortSignal, progress?: (done: number, total: number) => void) {
  const start = performance.now();
  let stage: 'prepare' | 'save' | 'commit' = 'prepare';
  let percent = 0;
  let files = 0;
  const attempt = ++attempts;
  const stats = () => ({ stage, attempt, percent, files, elapsed_ms: Math.round(performance.now() - start) });
  track('immerse_import_started', { attempt, lessons: selected.length });
  try {
    const result = await runImport(library, accountId, preview, destination, selected, signal, (done, total) => {
      stage = done === total ? 'commit' : 'save';
      files = total;
      // Thousands of files produce at most five checkpoints. A killed tab
      // may never get the chance to report an exception or cancellation.
      const next = Math.floor(4 * done / total) * 25;
      if (!done || next > percent) {
        percent = next;
        track('immerse_import_progress', stats());
      }
      progress?.(done, total);
    });
    track('immerse_import_completed', { ...stats(), lessons: result.added });
    return result;
  } catch (error) {
    if (signal?.aborted) track('immerse_import_cancelled', stats());
    else {
      track('immerse_import_failed', { ...stats(), error: errorKind(error) });
      report(stage, error);
    }
    throw error;
  }
}

async function runImport(library: Library, accountId: string, preview: ImmersePreview, destination: Destination,
  selected: string[], signal: AbortSignal | undefined, progress: (done: number, total: number) => void) {
  const name = 'newLanguage' in destination ? destination.newLanguage.trim() : '';
  const existing = 'languageId' in destination ? library.language(destination.languageId)
    : library.languages.find(row => !row.sample && row.name.trim().normalize().toLowerCase() === name.normalize().toLowerCase());
  if (existing?.sample || (!existing && (!name || name.length > 100))) throw new DOMException('Invalid language', 'InvalidStateError');
  const now = Date.now();
  const language = existing ?? { id: 'imm-lang-' + await key(name.normalize().toLowerCase()), name, sample: false, createdAt: now, updatedAt: now };
  const plan = await planImmerse(preview, language, !!existing, selected, signal);
  const { saveImmerse } = await import('./immerse-save');
  const added = await saveImmerse(library, accountId, plan, signal, progress);
  return { languageId: language.id, added };
}
