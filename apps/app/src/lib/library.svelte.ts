import { commit, readAll, readOne, type Change, type Stores } from './db';
import { releaseMedia } from './media';
import { sampleChanges } from './sample';
import type { Clip, ClipSource, Item, Language, Lesson, Level, StoredBlob } from './types';

type Listed = 'languages' | 'lessons' | 'items' | 'clips';
const LISTED: Listed[] = ['languages', 'lessons', 'items', 'clips'];

export const newId = () => crypto.randomUUID();
const stamp = () => ({ createdAt: Date.now(), updatedAt: Date.now() });

/** Bytes, not Blob objects: every IndexedDB implementation stores these reliably. */
async function toStored(blob: Blob): Promise<StoredBlob> {
  return { id: newId(), type: blob.type, data: await blob.arrayBuffer() };
}

/** The whole library in memory, minus media bytes. IndexedDB is the source of truth. */
export class Library {
  ready = $state(false);
  languages = $state.raw<Language[]>([]);
  lessons = $state.raw<Lesson[]>([]);
  items = $state.raw<Item[]>([]);
  clips = $state.raw<Clip[]>([]);

  #queue: Promise<unknown> = Promise.resolve();
  #channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('glean-library');

  constructor() {
    if (this.#channel) this.#channel.onmessage = () => void this.#serial(() => this.#read());
  }

  async load() {
    await this.#serial(async () => {
      if (!(await readOne('meta', 'sample-added'))) await commit(sampleChanges());
      await this.#read();
      this.ready = true;
    });
  }

  async #read() {
    const [languages, lessons, items, clips] = await Promise.all([readAll('languages'), readAll('lessons'), readAll('items'), readAll('clips')]);
    Object.assign(this, { languages, lessons, items, clips });
  }

  /** One write at a time, so a change is always built on the one before it. */
  #serial<T>(task: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(task);
    this.#queue = next.catch(() => {});
    return next;
  }

  write(build: () => Change[] | Promise<Change[]>): Promise<void> {
    return this.#serial(async () => {
      const changes = await build();
      if (!changes.length) return;
      await commit(changes); // memory only changes once the disk has
      for (const name of LISTED) {
        const relevant = changes.filter((change) => change.store === name);
        if (!relevant.length) continue;
        const rows = new Map<string, Stores[Listed]>(this[name].map((row) => [row.id, row]));
        for (const change of relevant) {
          if ('put' in change) rows.set(change.put.id, change.put as Stores[Listed]);
          else rows.delete(change.remove);
        }
        Object.assign(this, { [name]: [...rows.values()] });
      }
      this.#channel?.postMessage('changed');
    });
  }

  // Reading

  lesson = (id: string) => this.lessons.find((lesson) => lesson.id === id);
  language = (id: string) => this.languages.find((language) => language.id === id);
  itemsOf = (lessonId: string) => this.items.filter((item) => item.lessonId === lessonId).sort((a, b) => a.order - b.order);
  /** Newest first. */
  clipsOf = (itemId: string) => this.clips.filter((clip) => clip.itemId === itemId).sort((a, b) => b.createdAt - a.createdAt);
  mainClip = (item: Item) => {
    const clips = this.clipsOf(item.id);
    return clips.find((clip) => clip.id === item.mainClipId) ?? clips[0];
  };

  // Lessons

  async createLesson(input: { language: string; title: string; level: Level }): Promise<string> {
    const id = newId();
    const name = input.language.trim();
    await this.write(() => {
      const existing = this.languages.find((language) => !language.sample && language.name.toLocaleLowerCase() === name.toLocaleLowerCase());
      const language: Language = existing ?? { id: newId(), name, sample: false, ...stamp() };
      const lesson: Lesson = { id, languageId: language.id, title: input.title.trim() || 'First pictures', level: input.level, table: [], sample: false, ...stamp() };
      return [...(existing ? [] : [{ store: 'languages', put: language } as Change]), { store: 'lessons', put: lesson }];
    });
    void navigator.storage?.persist?.().catch(() => {});
    return id;
  }

  updateLesson(id: string, patch: (lesson: Lesson) => Partial<Pick<Lesson, 'title' | 'level' | 'table'>>) {
    return this.write(() => {
      const lesson = this.lesson(id);
      return lesson ? [{ store: 'lessons', put: { ...lesson, ...patch(lesson), updatedAt: Date.now() } }] : [];
    });
  }

  deleteLesson(id: string) {
    return this.write(() => {
      const lesson = this.lesson(id);
      if (!lesson) return [];
      const lastOne = !this.lessons.some((other) => other.id !== id && other.languageId === lesson.languageId);
      return [
        { store: 'lessons', remove: id },
        ...(lastOne ? [{ store: 'languages', remove: lesson.languageId } as Change] : []),
        ...this.itemsOf(id).flatMap((item) => this.#removeItem(item)),
      ];
    });
  }

  restoreSample() {
    return this.write(() => sampleChanges());
  }

  // Items

  async addItem(lessonId: string, input: { cue?: string; expression?: string; image?: Blob; onTable?: boolean }): Promise<string> {
    const id = newId();
    const picture = input.image ? await toStored(input.image) : null;
    await this.write(() => {
      const lesson = this.lesson(lessonId);
      if (!lesson) throw new Error('This lesson no longer exists.');
      const item: Item = {
        id, lessonId, order: (this.itemsOf(lessonId).at(-1)?.order ?? -1) + 1,
        cue: input.cue?.trim() ?? '', expression: input.expression?.trim() ?? '', note: '',
        image: picture && { kind: 'blob', id: picture.id },
        flagged: false, mainClipId: null, right: 0, missed: 0, ...stamp(),
      };
      const changes: Change[] = [{ store: 'items', put: item }];
      if (picture) changes.push({ store: 'blobs', put: picture });
      if (input.onTable) changes.push({ store: 'lessons', put: { ...lesson, table: [...lesson.table, id], updatedAt: Date.now() } });
      return changes;
    });
    return id;
  }

  updateItem(id: string, patch: (item: Item) => Partial<Pick<Item, 'cue' | 'expression' | 'note' | 'flagged' | 'mainClipId' | 'right' | 'missed'>>) {
    return this.write(() => {
      const item = this.items.find((candidate) => candidate.id === id);
      return item ? [{ store: 'items', put: { ...item, ...patch(item), updatedAt: Date.now() } }] : [];
    });
  }

  async setPicture(id: string, image: Blob) {
    const picture = await toStored(image);
    await this.write(() => {
      const item = this.items.find((candidate) => candidate.id === id);
      if (!item) return [];
      return [
        { store: 'items', put: { ...item, image: { kind: 'blob', id: picture.id }, updatedAt: Date.now() } },
        { store: 'blobs', put: picture },
        ...this.#dropMedia(item.image),
      ];
    });
  }

  /** Moves an item past its neighbour, renumbering in case a restore left ties. */
  moveItem(id: string, by: -1 | 1) {
    return this.write(() => {
      const item = this.items.find((candidate) => candidate.id === id);
      if (!item) return [];
      const siblings = this.itemsOf(item.lessonId);
      const from = siblings.indexOf(item);
      if (!siblings[from + by]) return [];
      siblings.splice(from + by, 0, ...siblings.splice(from, 1));
      return siblings.flatMap((sibling, order): Change[] => (sibling.order === order ? [] : [{ store: 'items', put: { ...sibling, order, updatedAt: Date.now() } }]));
    });
  }

  deleteItem(id: string) {
    return this.write(() => {
      const item = this.items.find((candidate) => candidate.id === id);
      const lesson = item && this.lesson(item.lessonId);
      if (!item || !lesson) return [];
      return [...this.#removeItem(item), { store: 'lessons', put: { ...lesson, table: lesson.table.filter((other) => other !== id), updatedAt: Date.now() } }];
    });
  }

  answer(id: string, right: boolean) {
    return this.updateItem(id, (item) => (right ? { right: item.right + 1 } : { missed: item.missed + 1 }));
  }

  // Sound

  async addClip(itemId: string, blob: Blob, source: ClipSource, seconds: number | null) {
    const sound = await toStored(blob);
    await this.write(() => {
      const item = this.items.find((candidate) => candidate.id === itemId);
      if (!item) throw new Error('This item no longer exists, so the sound was not saved.');
      const clip: Clip = { id: newId(), itemId, media: { kind: 'blob', id: sound.id }, source, seconds, ...stamp() };
      // A real voice replaces the previous choice until the learner picks another.
      return [
        { store: 'blobs', put: sound },
        { store: 'clips', put: clip },
        { store: 'items', put: { ...item, mainClipId: clip.id, updatedAt: Date.now() } },
      ];
    });
  }

  deleteClip(id: string) {
    return this.write(() => {
      const clip = this.clips.find((candidate) => candidate.id === id);
      if (!clip) return [];
      const item = this.items.find((candidate) => candidate.mainClipId === id);
      return [
        { store: 'clips', remove: id },
        ...this.#dropMedia(clip.media),
        ...(item ? [{ store: 'items', put: { ...item, mainClipId: null, updatedAt: Date.now() } } as Change] : []),
      ];
    });
  }

  #removeItem(item: Item): Change[] {
    return [
      { store: 'items', remove: item.id },
      ...this.#dropMedia(item.image),
      ...this.clipsOf(item.id).flatMap((clip): Change[] => [{ store: 'clips', remove: clip.id }, ...this.#dropMedia(clip.media)]),
    ];
  }

  #dropMedia(ref: Item['image']): Change[] {
    if (ref?.kind !== 'blob') return [];
    releaseMedia(ref);
    return [{ store: 'blobs', remove: ref.id }];
  }
}

export const library = new Library();
