export type Level = 'words' | 'routines' | 'stories';

/** Bytes live in the `blobs` store; bundled sample files are referenced by path. */
export type MediaRef = { kind: 'blob'; id: string } | { kind: 'asset'; path: string };

interface Base {
  id: string;
  createdAt: number;
  updatedAt: number;
}

// Every optional field below arrived after the first release. Rows saved by
// that release stay valid exactly as they are, and it ignores what it doesn't
// know, so the database itself never needed a new version.

export interface Language extends Base {
  name: string;
  sample: boolean;
}

/** Another way of telling a routine, besides the first. */
export interface Pass {
  id: string;
  name: string;
}

export interface Lesson extends Base {
  languageId: string;
  title: string;
  level: Level;
  /** Items currently laid out on the table, in table order. */
  table: string[];
  sample: boolean;
  /** Where a routine happens, or what a story is about. */
  about?: string;
  /** Pictures of the setting. */
  photos?: MediaRef[];
  passes?: Pass[];
  /** Whoever told the story. Any name will do. */
  speaker?: string;
  /** The starting idea it grew from, which also picks its poster. */
  idea?: string;
}

/** What a speaker confirmed, word for word. It stops counting once the text differs. */
export interface Checked {
  text: string;
  at: number;
}

/** A word or phrase in a transcript to ask about. Offsets are into the line's text. */
export interface Mark {
  id: string;
  from: number;
  to: number;
  /** The word it became, once kept. */
  itemId?: string;
}

/** Part of a transcript, tied to a moment in the recording when that's known. */
export interface Line {
  id: string;
  at: number | null;
  text: string;
  checkedAt: number | null;
  marks: Mark[];
}

/** Where in a story a word was heard. `context` survives even if the story doesn't. */
export interface Origin {
  itemId: string;
  lineId: string;
  at: number | null;
  context: string;
}

/** Personal recall of one particular prompt. Never a speaker check. */
export interface Attempt {
  id: string;
  at: number;
  revision: string;
  direction: 'listen' | 'say';
  grade: 'again' | 'hard' | 'good';
  /** The FSRS-6 state immediately after this answer. */
  due: number;
  stability: number;
  difficulty: number;
  state: 1 | 2 | 3;
}

export interface Item extends Base {
  lessonId: string;
  order: number;
  /** The learner's own reminder of what the picture shows. Not a translation. */
  cue: string;
  /** What the speaker said, written however the learner likes. */
  expression: string;
  note: string;
  image: MediaRef | null;
  /** Bookmarked to come back to. */
  flagged: boolean;
  /** The take used in practice. Falls back to the newest one. */
  mainClipId: string | null;
  right: number;
  missed: number;
  recall?: Attempt[];
  checked?: Checked | null;
  /** A long recording of a story, with its transcript in `lines`. */
  kind?: 'telling';
  lines?: Line[];
  /** Set together when this is a routine step told another way. */
  stepId?: string;
  passId?: string;
  origin?: Origin;
}

export type ClipSource = 'recorded' | 'imported' | 'sample';

export interface Clip extends Base {
  itemId: string;
  media: MediaRef;
  source: ClipSource;
  seconds: number | null;
}

export interface StoredBlob {
  id: string;
  type: string;
  data: ArrayBuffer;
}

export interface LevelInfo {
  id: Level;
  name: string;
  /** One lesson of this kind. */
  one: string;
  blurb: string;
  ordered: boolean;
}

export const LEVELS: LevelInfo[] = [
  { id: 'words', name: 'Words', one: 'Words', blurb: 'Match a photo or a phrase to a recording.', ordered: false },
  { id: 'routines', name: 'Routines', one: 'Routine', blurb: 'Record the same steps a few different ways.', ordered: true },
  { id: 'stories', name: 'Stories', one: 'Story', blurb: 'Transcribe a story and save words from it.', ordered: true },
];

export const levelOf = (id: Level) => LEVELS.find((level) => level.id === id)!;

/** A practice answer never counts here. Only a speaker's word on this exact text does. */
export const isChecked = (item: Item) => !!item.expression && item.checked?.text === item.expression;
