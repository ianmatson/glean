export type Level = 'words' | 'routines' | 'stories';

/** Bytes live in the `blobs` store; bundled sample files are referenced by path. */
export type MediaRef = { kind: 'blob'; id: string } | { kind: 'asset'; path: string };

interface Base {
  id: string;
  createdAt: number;
  updatedAt: number;
}

export interface Language extends Base {
  name: string;
  sample: boolean;
}

export interface Lesson extends Base {
  languageId: string;
  title: string;
  level: Level;
  /** Items currently laid out in Interact, in table order. */
  table: string[];
  sample: boolean;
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
  flagged: boolean;
  /** The take used in Review. Falls back to the newest one. */
  mainClipId: string | null;
  right: number;
  missed: number;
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

export const LEVELS: { id: Level; name: string; blurb: string; ordered: boolean }[] = [
  { id: 'words', name: 'Words', blurb: 'Things you can point to, in any order.', ordered: false },
  { id: 'routines', name: 'Routines', blurb: 'The steps of something people do, kept in order.', ordered: true },
  { id: 'stories', name: 'Stories', blurb: 'Pictures that follow what happened, kept in order.', ordered: true },
];

export const levelOf = (id: Level) => LEVELS.find((level) => level.id === id)!;
