import { Changed, current, FIRST, libraryName, libraryOf, readOne, readRows, type Change, type Stores } from './db';
import { read as readDevice } from './device';
import { reviewed, type Destination, type Draft } from './draft';
import { releaseMedia } from './media';
import { track } from '../../../../packages/telemetry/browser';
import { missingSample, SAMPLE_LESSON, SAMPLE_LESSONS } from './sample';
import { linesOf } from './transcript';
import { isChecked, type Clip, type ClipSource, type Item, type Language, type Lesson, type Level, type Line, type MediaRef, type Origin, type StoredBlob } from './types';

type Listed = 'languages' | 'lessons' | 'items' | 'clips';
const LISTED: Listed[] = ['languages', 'lessons', 'items', 'clips'];
type Gone = { [K in Listed]?: Stores[K][] };
export type Undo = () => Promise<void>;

export const newId = (): string => crypto.randomUUID();
/** The same on every device, so two halves of a routine meet when a backup is restored. */
export const tellingId = (stepId: string, passId: string) => `${stepId}-${passId}`;
const stamp = () => ({ createdAt: Date.now(), updatedAt: Date.now() });

/** Bytes, not Blob objects: every IndexedDB implementation stores these reliably. */
async function toStored(blob: Blob): Promise<StoredBlob> {
  return { id: newId(), type: blob.type, data: await blob.arrayBuffer() };
}

function group<T>(rows: readonly T[], key: (row: T) => string, order: (a: T, b: T) => number): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const list = groups.get(key(row));
    if (list) list.push(row);
    else groups.set(key(row), [row]);
  }
  for (const list of groups.values()) list.sort(order);
  return groups;
}

// A session can be planned outside a reactive effect. In that case a
// disconnected derived value may rebuild its index for every single word.
// The library replaces its raw arrays on every write, so use the array itself
// as the cache key. Each read still subscribes to the current array.
function index<T, V extends object>(build: (rows: T[]) => V) {
  const cache = new WeakMap<T[], V>();
  return (rows: T[]) => {
    const found = cache.get(rows);
    if (found) return found;
    const value = build(rows);
    cache.set(rows, value);
    return value;
  };
}

const lessonById = index((rows: Lesson[]) => new Map(rows.map(row => [row.id, row])));
const itemById = index((rows: Item[]) => new Map(rows.map(row => [row.id, row])));
const itemsByLesson = index((rows: Item[]) => group(rows, item => item.lessonId, (a, b) => a.order - b.order || a.createdAt - b.createdAt));
const clipsByItem = index((rows: Clip[]) => group(rows, clip => clip.itemId, (a, b) => b.createdAt - a.createdAt));
const tellingOf = index((rows: Item[]) => new Map(rows.flatMap(item => item.stepId ? [[`${item.stepId}/${item.passId}`, item] as const] : [])));

const FIRST_TITLE: Record<Level, string> = { words: 'First words', routines: 'A routine', stories: 'A story' };

export interface NewItem {
  cue?: string;
  expression?: string;
  image?: Blob;
  onTable?: boolean;
  flagged?: boolean;
  /** Another way of telling this step. */
  stepId?: string;
  passId?: string;
  origin?: Origin;
}

export interface Progress {
  items: number;
  recorded: number;
  written: number;
  checked: number;
  flagged: number;
}

/** The whole library in memory, minus media bytes. IndexedDB is the source of truth. */
export class Library {
  ready = $state(false);
  changed = (_practice: boolean) => {};
  #version = '';
  #practiced = false;

  /** Only the final local transaction competes with the editor for a turn. */
  applyCloud = (save: () => Promise<void>) => this.#serial(async () => {
    await save();
    await this.#read();
    this.#channel?.postMessage('received');
  });
  languages = $state.raw<Language[]>([]);
  lessons = $state.raw<Lesson[]>([]);
  items = $state.raw<Item[]>([]);
  clips = $state.raw<Clip[]>([]);

  #queue: Promise<unknown> = Promise.resolve();
  #channel: BroadcastChannel | null = null;

  async load() {
    // Tabs with the same library open keep each other in step. No other one hears of it.
    this.#channel ??= typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`${libraryName()}-library`);
    if (this.#channel) this.#channel.onmessage = (event) => void this.#serial(async () => {
      await this.#read();
      if (event.data !== 'received') this.changed(event.data === 'practice');
    });
    await this.#serial(async () => {
      await this.#read();
      this.ready = true;
    });
  }

  async #read() {
    const { rows, version } = await current().snapshot();
    Object.assign(this, rows);
    this.#version = version;
  }

  /** One write at a time, so a change is always built on the one before it. */
  #serial<T>(task: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(task);
    this.#queue = next.catch(() => {});
    return next;
  }

  /** Waits until everything asked for so far has been written down, or has failed to be. */
  async settled() {
    for (let last; last !== this.#queue; ) await (last = this.#queue);
  }

  write(build: () => Change[] | Promise<Change[]>, lasting = false, practice = false): Promise<void> {
    return this.#serial(async () => {
      // A different tab may have pulled a deletion before its broadcast
      // reaches us. Never restore stale rows over the newer transaction.
      if (this.#version !== await current().version()) await this.#read();
      const changes = await build();
      if (!changes.length) return;
      const stamp = newId();
      await current().commit(changes, lasting, this.#version, stamp);
      this.#version = stamp;
      if (practice && !this.#practiced) {
        this.#practiced = true;
        track('practice_started');
      }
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
      this.#channel?.postMessage(practice ? 'practice' : 'changed');
      if (changes.some(c => c.store !== 'meta' && c.store !== 'blobs')) this.changed(practice);
    });
  }

  // Reading

  lesson = (id: string) => lessonById(this.lessons).get(id);
  language = (id: string) => this.languages.find((language) => language.id === id);
  item = (id: string | undefined) => (id ? itemById(this.items).get(id) : undefined);
  /** Newest work first. */
  lessonsOf = (languageId: string) => this.lessons.filter((lesson) => lesson.languageId === languageId).sort((a, b) => b.updatedAt - a.updatedAt);
  /** Everything in a lesson, in order, whatever it is. */
  itemsOf = (lessonId: string) => itemsByLesson(this.items).get(lessonId) ?? [];
  /** The pictures and expressions themselves: not other tellings of a step, story recordings or words kept from them. */
  cardsOf = (lessonId: string) => this.itemsOf(lessonId).filter((item) => !item.stepId && !item.origin && item.kind !== 'telling');
  tellingsOf = (lessonId: string) => this.itemsOf(lessonId).filter((item) => item.kind === 'telling');
  keptFrom = (lessonId: string) => this.itemsOf(lessonId).filter((item) => !!item.origin);
  /** How a step was told in one pass. The first pass is the step itself. */
  told = (step: Item, passId: string) => (passId ? tellingOf(this.items).get(`${step.id}/${passId}`) : step);
  /** Newest first. */
  clipsOf = (itemId: string) => clipsByItem(this.clips).get(itemId) ?? [];
  mainClip = (item: Item) => {
    const clips = this.clipsOf(item.id);
    return clips.find((clip) => clip.id === item.mainClipId) ?? clips[0];
  };
  /** A step told another way still shows the step. */
  pictureOf = (item: Item): MediaRef | null => item.image ?? this.item(item.stepId)?.image ?? null;
  cueOf = (item: Item): string => item.cue || this.item(item.stepId)?.cue || '';
  passOf = (item: Item) => (item.passId ? this.lesson(item.lessonId)?.passes?.find((pass) => pass.id === item.passId)?.name : undefined);
  /** Whatever can be practiced on its own: story recordings have their own place. */
  heard = (items: readonly Item[]) => items.filter((item) => item.kind !== 'telling' && clipsByItem(this.clips).has(item.id));

  progress = (lessonId: string): Progress => {
    const items = this.itemsOf(lessonId).filter((item) => item.kind !== 'telling' && (!item.stepId || clipsByItem(this.clips).has(item.id) || item.expression));
    const count = (test: (item: Item) => boolean) => items.reduce((sum, item) => sum + Number(test(item)), 0);
    return { items: items.length, recorded: count((item) => clipsByItem(this.clips).has(item.id)), written: count((item) => !!item.expression), checked: count(isChecked), flagged: count((item) => item.flagged) };
  };

  // Languages

  async createLanguage(name: string): Promise<string> {
    let id = newId();
    await this.write(() => {
      const existing = this.#named(name);
      if (existing) id = existing.id;
      return existing ? [] : [{ store: 'languages', put: { id, name: name.trim(), sample: false, ...stamp() } }];
    });
    this.#persist();
    return id;
  }

  #named = (name: string) => this.languages.find((language) => !language.sample && language.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase());

  renameLanguage(id: string, name: string) {
    return this.write(() => {
      const language = this.language(id);
      return language && name.trim() ? [{ store: 'languages', put: { ...language, name: name.trim(), updatedAt: Date.now() } }] : [];
    });
  }

  deleteLanguage(id: string): Promise<Undo> {
    return this.#discard(() => {
      const language = this.language(id);
      if (!language) return null;
      const lessons = this.lessonsOf(id);
      const items = lessons.flatMap((lesson) => this.itemsOf(lesson.id));
      return { gone: { languages: [language], lessons, items, clips: items.flatMap((item) => this.clipsOf(item.id)) } };
    });
  }

  /** Asks the browser not to clear the library when space runs low. */
  #persist() {
    void globalThis.navigator?.storage?.persist?.().catch(() => {});
  }

  // Lessons

  /** Commit one approved draft before acknowledging it to the server. A retry
   * must never replace later edits, even if another device already synced it. */
  async addDraft(draft: Draft, destination: Destination, expectedAccountId?: string): Promise<string> {
    const { id, level, title, entries, target } = reviewed(draft, destination);
    const save = () => this.write(async () => {
      const { account, first } = await readDevice();
      if (!account || (expectedAccountId !== undefined && expectedAccountId !== account)
        || libraryName() !== (first === account ? FIRST : libraryOf(account))) {
        throw new DOMException('Account changed', 'InvalidStateError');
      }
      if (this.lesson(id)) return [];
      // Stable keys let two identical saves converge even before the devices have synced.
      const rows: Change[] = [];
      let language = 'languageId' in target ? this.language(target.languageId) : this.#named(target.newLanguage);
      // Removing the bundled sample deletes its entire language.
      if (language?.sample) throw new DOMException('Choose your own language', 'DataError');
      if (!language) {
        if (!('newLanguage' in target) || this.language(`mcp-${id}`)) throw new Changed();
        language = { id: `mcp-${id}`, name: target.newLanguage, sample: false, ...stamp() };
        rows.push({ store: 'languages', put: language });
      }
      const lesson: Lesson = { id, languageId: language.id, title, level, table: [], sample: false, ...stamp() };
      rows.push({ store: 'lessons', put: lesson });
      for (const [order, entry] of entries.entries()) {
        const key = `mcp-${id}-${order}`;
        if (this.item(key)) throw new Changed();
        rows.push({ store: 'items', put: { ...this.#blank(key, id, order, entry), note: entry.note } });
      }
      return rows;
    }, true);
    try {
      await save();
    } catch (error) {
      // A simultaneous save in a second tab can win the version check.
      if (!(error instanceof Changed)) throw error;
      await save();
    }
    this.#persist();
    return id;
  }

  async createLesson(input: { language?: string; languageId?: string; title?: string; level: Level; idea?: string; about?: string; cues?: { cue: string; expression?: string }[] }): Promise<string> {
    const id = newId();
    await this.write(() => {
      const existing = input.languageId ? this.language(input.languageId) : this.#named(input.language ?? '');
      const language: Language = existing ?? { id: newId(), name: input.language!.trim(), sample: false, ...stamp() };
      const lesson: Lesson = { id, languageId: language.id, title: input.title?.trim() || FIRST_TITLE[input.level], level: input.level, table: [], sample: false, ...stamp() };
      if (input.idea) lesson.idea = input.idea;
      if (input.about?.trim()) lesson.about = input.about.trim();
      return [
        ...(existing ? [] : [{ store: 'languages', put: language } as Change]),
        { store: 'lessons', put: lesson },
        ...(input.cues ?? []).map(({ cue, expression = '' }, order): Change => ({ store: 'items', put: this.#blank(newId(), id, order, { cue, expression }) })),
      ];
    });
    this.#persist();
    track('lesson_created');
    return id;
  }

  updateLesson(id: string, patch: (lesson: Lesson) => Partial<Pick<Lesson, 'title' | 'level' | 'table' | 'about' | 'speaker' | 'passes'>>) {
    return this.write(() => {
      const lesson = this.lesson(id);
      return lesson ? [{ store: 'lessons', put: { ...lesson, ...patch(lesson), updatedAt: Date.now() } }] : [];
    });
  }

  deleteLesson(id: string): Promise<Undo> {
    return this.#discard(() => {
      const lesson = this.lesson(id);
      if (!lesson) return null;
      const items = this.itemsOf(id);
      // A language someone is learning outlives its lessons. The sample doesn't.
      const lastSample = lesson.sample && !this.lessons.some((other) => other.id !== id && other.languageId === lesson.languageId);
      const language = this.language(lesson.languageId);
      return { gone: { lessons: [lesson], items, clips: items.flatMap((item) => this.clipsOf(item.id)), languages: lastSample && language ? [language] : [] } };
    });
  }

  /** Opens the sample as it was left, adding it only when it isn't there. */
  async openSample(): Promise<string> {
    // The second set comes along the first time. After that, someone may have deleted it on purpose.
    await this.write(async () => missingSample(this.lessons, this.languages, (await readOne('meta', 'sample-added')) ? [SAMPLE_LESSON] : SAMPLE_LESSONS));
    return SAMPLE_LESSON;
  }

  /** Brings back every sample lesson that was deleted. */
  restoreSample() {
    return this.write(() => missingSample(this.lessons, this.languages));
  }

  async addPhoto(lessonId: string, image: Blob) {
    const picture = await toStored(image);
    await this.write(() => {
      const lesson = this.lesson(lessonId);
      if (!lesson) throw new Error('This lesson no longer exists.');
      return [
        { store: 'blobs', put: picture },
        { store: 'lessons', put: { ...lesson, photos: [...(lesson.photos ?? []), { kind: 'blob', id: picture.id }], updatedAt: Date.now() } },
      ];
    });
  }

  removePhoto(lessonId: string, index: number): Promise<Undo> {
    return this.#discard(() => {
      const lesson = this.lesson(lessonId);
      const photo = lesson?.photos?.[index];
      if (!lesson || !photo) return null;
      return {
        gone: {},
        media: [photo],
        put: [{ store: 'lessons', put: { ...lesson, photos: lesson.photos!.toSpliced(index, 1), updatedAt: Date.now() } }],
        back: () => {
          const now = this.lesson(lessonId);
          if (!now) throw new Error('This lesson no longer exists.');
          return [{ store: 'lessons', put: { ...now, photos: (now.photos ?? []).toSpliced(index, 0, photo) } }];
        },
      };
    });
  }

  // Items

  #blank(id: string, lessonId: string, order: number, input: NewItem, picture: StoredBlob | null = null): Item {
    const item: Item = {
      id, lessonId, order, cue: input.cue?.trim() ?? '', expression: input.expression?.trim() ?? '', note: '',
      image: picture && { kind: 'blob', id: picture.id },
      flagged: input.flagged ?? false, mainClipId: null, right: 0, missed: 0, ...stamp(),
    };
    if (input.stepId) Object.assign(item, { stepId: input.stepId, passId: input.passId });
    if (input.origin) item.origin = input.origin;
    return item;
  }

  #nextOrder = (lessonId: string) => (this.itemsOf(lessonId).at(-1)?.order ?? -1) + 1;

  async addItem(lessonId: string, input: NewItem): Promise<string> {
    const id = input.stepId ? tellingId(input.stepId, input.passId!) : newId();
    const picture = input.image ? await toStored(input.image) : null;
    await this.write(() => {
      const lesson = this.lesson(lessonId);
      if (!lesson) throw new Error('This lesson no longer exists.');
      if (this.item(id)) return [];
      const order = this.item(input.stepId)?.order ?? this.#nextOrder(lessonId);
      const changes: Change[] = [{ store: 'items', put: this.#blank(id, lessonId, order, input, picture) }];
      if (picture) changes.push({ store: 'blobs', put: picture });
      changes.push({ store: 'lessons', put: { ...lesson, table: input.onTable ? [...lesson.table, id] : lesson.table, updatedAt: Date.now() } });
      return changes;
    });
    return id;
  }

  /** A whole pasted list at once: all of it is kept, or none. */
  async addList(lessonId: string, list: { cue: string; expression: string }[]): Promise<string[]> {
    const ids = list.map(newId);
    await this.write(() => {
      const lesson = this.lesson(lessonId);
      if (!lesson) throw new Error('This lesson no longer exists.');
      const first = this.#nextOrder(lessonId);
      return [
        ...list.map((entry, i): Change => ({ store: 'items', put: this.#blank(ids[i]!, lessonId, first + i, entry) })),
        { store: 'lessons', put: { ...lesson, updatedAt: Date.now() } },
      ];
    });
    return ids;
  }

  updateItem(id: string, patch: (item: Item) => Partial<Pick<Item, 'cue' | 'expression' | 'note' | 'flagged' | 'mainClipId' | 'right' | 'missed' | 'lines'>>) {
    return this.write(() => {
      const item = this.item(id);
      if (!item) return [];
      const next = { ...item, ...patch(item), updatedAt: Date.now() };
      // What a speaker confirmed was the old wording.
      if (next.expression !== item.expression && item.checked) next.checked = null;
      return [{ store: 'items', put: next }];
    });
  }

  /** Records, or takes back, that a speaker confirmed exactly what is written. */
  check(id: string, right: boolean) {
    return this.write(() => {
      const item = this.item(id);
      if (!item || (right && !item.expression)) return [];
      return [{ store: 'items', put: { ...item, checked: right ? { text: item.expression, at: Date.now() } : null, updatedAt: Date.now() } }];
    });
  }

  async setPicture(id: string, image: Blob) {
    const picture = await toStored(image);
    await this.write(() => {
      const item = this.item(id);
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
      const item = this.item(id);
      if (!item) return [];
      const siblings = this.#row(item);
      const from = siblings.indexOf(item);
      if (!siblings[from + by]) return [];
      return this.#number(siblings.toSpliced(from, 1).toSpliced(from + by, 0, item));
    });
  }

  /** Puts a lesson's cards in the order given. Any left out keep their place at the end. */
  reorder(lessonId: string, ids: readonly string[]) {
    return this.write(() => {
      const cards = this.cardsOf(lessonId);
      const wanted = ids.map((id) => cards.find((card) => card.id === id)).filter((card) => !!card);
      return this.#number([...wanted, ...cards.filter((card) => !ids.includes(card.id))]);
    });
  }

  #row = (item: Item) => (item.origin ? this.keptFrom(item.lessonId) : item.kind ? this.tellingsOf(item.lessonId) : this.cardsOf(item.lessonId));

  /** Other tellings of a step travel with it. */
  #number = (row: Item[]): Change[] =>
    row.flatMap((item, order) =>
      [item, ...this.itemsOf(item.lessonId).filter((other) => other.stepId === item.id)].flatMap((entry): Change[] => (entry.order === order ? [] : [{ store: 'items', put: { ...entry, order, updatedAt: Date.now() } }])),
    );

  deleteItem(id: string): Promise<Undo> {
    return this.#discard(() => {
      const item = this.item(id);
      const lesson = item && this.lesson(item.lessonId);
      if (!item || !lesson) return null;
      const items = [item, ...this.itemsOf(lesson.id).filter((other) => other.stepId === id)];
      const onTable = lesson.table.includes(id);
      return {
        gone: { items, clips: items.flatMap((entry) => this.clipsOf(entry.id)) },
        put: onTable ? [{ store: 'lessons', put: { ...lesson, table: lesson.table.filter((other) => other !== id), updatedAt: Date.now() } }] : [],
        back: () => {
          const now = this.lesson(lesson.id);
          if (!now) throw new Error('This lesson no longer exists.');
          return onTable && !now.table.includes(id) ? [{ store: 'lessons', put: { ...now, table: [...now.table, id] } }] : [];
        },
      };
    });
  }

  /** Counts a practice answer. It says nothing about whether the writing is right. */
  answer(id: string, right: boolean) {
    return this.write(() => {
      const item = this.item(id);
      const key = right ? 'right' : 'missed';
      return item ? [{ store: 'items', put: { ...item, [key]: item[key] + 1, updatedAt: Date.now() } }] : [];
    }, false, true);
  }

  // Routines

  /** Removes one way of telling a routine, with everything recorded for it. */
  deletePass(lessonId: string, passId: string): Promise<Undo> {
    return this.#discard(() => {
      const lesson = this.lesson(lessonId);
      const pass = lesson?.passes?.find((entry) => entry.id === passId);
      if (!lesson || !pass) return null;
      const at = lesson.passes!.indexOf(pass);
      const items = this.itemsOf(lessonId).filter((item) => item.passId === passId);
      return {
        gone: { items, clips: items.flatMap((item) => this.clipsOf(item.id)) },
        put: [{ store: 'lessons', put: { ...lesson, passes: lesson.passes!.toSpliced(at, 1), updatedAt: Date.now() } }],
        back: () => {
          const now = this.lesson(lessonId);
          if (!now) throw new Error('This lesson no longer exists.');
          return [{ store: 'lessons', put: { ...now, passes: (now.passes ?? []).toSpliced(at, 0, pass) } }];
        },
      };
    });
  }

  // Stories

  /** A story recording is an item of its own, so its transcript and sound travel together. */
  async addTelling(lessonId: string, sound: Blob, source: ClipSource, seconds: number | null, name = '', clearDraft: Change[] = []): Promise<string> {
    const id = newId();
    const stored = await toStored(sound);
    await this.write(() => {
      const lesson = this.lesson(lessonId);
      if (!lesson) throw new Error('This lesson no longer exists, so the recording was not saved.');
      const count = this.tellingsOf(lessonId).length;
      const clip: Clip = { id: newId(), itemId: id, media: { kind: 'blob', id: stored.id }, source, seconds, ...stamp() };
      const cue = name.trim() || (count ? `Recording ${count + 1}` : 'First telling');
      return [
        ...clearDraft,
        { store: 'blobs', put: stored },
        { store: 'clips', put: clip },
        { store: 'items', put: { ...this.#blank(id, lessonId, this.#nextOrder(lessonId), { cue }), kind: 'telling', lines: [], mainClipId: clip.id } },
        { store: 'lessons', put: { ...lesson, updatedAt: Date.now() } },
      ];
    }, source === 'recorded');
    this.#persist();
    return id;
  }

  /**
   * Opens a card as a recording with its transcript beside it. The first
   * release kept the parts of a story as cards. What was written there stays.
   */
  async asTelling(id: string): Promise<Undo> {
    let before: Item | undefined;
    await this.write(() => {
      const item = this.item(id);
      if (!item || item.kind || !this.clipsOf(id).length) return [];
      before = item;
      const checkedAt = isChecked(item) ? item.checked!.at : null;
      const lines = linesOf(item.expression).map((line) => ({ ...line, checkedAt }));
      return [{ store: 'items', put: { ...item, kind: 'telling', cue: item.cue || 'First telling', lines, updatedAt: Date.now() } }];
    });
    return () => this.write(() => (before && this.item(id) ? [{ store: 'items', put: { ...before, updatedAt: Date.now() } }] : []));
  }

  /**
   * Turns a marked phrase into an item of its own, bookmarked and tied to the
   * moment it was heard. The same phrase twice in a story is one word.
   */
  async keepWord(tellingId: string, lineId: string, markId: string, cue = ''): Promise<string> {
    let id = newId();
    await this.write(() => {
      const telling = this.item(tellingId);
      const lines = telling?.lines;
      const line = lines?.find((entry) => entry.id === lineId);
      const mark = line?.marks.find((entry) => entry.id === markId);
      if (!telling || !lines || !line || !mark) throw new Error('That phrase is no longer in the transcript.');
      const expression = line.text.slice(mark.from, mark.to);
      const known = this.keptFrom(telling.lessonId).find((item) => item.expression.toLocaleLowerCase() === expression.toLocaleLowerCase());
      if (known) id = known.id;
      const next: Line[] = lines.map((entry) => (entry === line ? { ...line, marks: line.marks.map((other) => (other === mark ? { ...mark, itemId: id } : other)) } : entry));
      const origin: Origin = { itemId: tellingId, lineId, at: line.at, context: line.text };
      return [
        ...(known ? [] : [{ store: 'items', put: this.#blank(id, telling.lessonId, this.#nextOrder(telling.lessonId), { expression, cue, flagged: true, origin }) } as Change]),
        { store: 'items', put: { ...telling, lines: next, updatedAt: Date.now() } },
      ];
    });
    return id;
  }

  // Sound

  async addClip(itemId: string, blob: Blob, source: ClipSource, seconds: number | null, clearDraft: Change[] = []): Promise<string> {
    const id = newId();
    const sound = await toStored(blob);
    await this.write(() => {
      const item = this.item(itemId);
      if (!item) throw new Error('This item no longer exists, so the sound was not saved.');
      const clip: Clip = { id, itemId, media: { kind: 'blob', id: sound.id }, source, seconds, ...stamp() };
      // A real voice replaces the previous choice until the learner picks another.
      return [
        ...clearDraft,
        { store: 'blobs', put: sound },
        { store: 'clips', put: clip },
        { store: 'items', put: { ...item, mainClipId: clip.id, updatedAt: Date.now() } },
      ];
    }, source === 'recorded');
    return id;
  }

  deleteClip(id: string): Promise<Undo> {
    return this.#discard(() => {
      const clip = this.clips.find((candidate) => candidate.id === id);
      const item = clip && this.item(clip.itemId);
      if (!clip) return null;
      const chosen = item?.mainClipId === id;
      return {
        gone: { clips: [clip] },
        put: chosen ? [{ store: 'items', put: { ...item, mainClipId: null, updatedAt: Date.now() } }] : [],
        back: () => {
          const now = this.item(clip.itemId);
          if (!now) throw new Error('This item no longer exists.');
          return chosen && !now.mainClipId ? [{ store: 'items', put: { ...now, mainClipId: id } }] : [];
        },
      };
    });
  }

  // Deleting

  /**
   * Rows go at once. Their media is only listed for removal, so undoing is
   * instant and a crash in between never leaves half a recording behind.
   */
  async #discard(find: () => { gone: Gone; media?: MediaRef[]; put?: Change[]; back?: () => Change[] } | null): Promise<Undo> {
    const trash = `trash:${newId()}`;
    let rows: Change[] = [];
    let back: (() => Change[]) | undefined;
    await this.write(() => {
      const found = find();
      if (!found) return [];
      const { gone, media = [], put = [] } = found;
      back = found.back;
      const all = LISTED.flatMap((store) => (gone[store] ?? []).map((row) => ({ store, row })));
      rows = all.map(({ store, row }) => ({ store, put: row }) as Change);
      const refs = [...media, ...(gone.items ?? []).map((item) => item.image), ...(gone.clips ?? []).map((clip) => clip.media), ...(gone.lessons ?? []).flatMap((lesson) => lesson.photos ?? [])];
      const blobs = refs.flatMap((ref) => (ref?.kind === 'blob' ? [ref.id] : []));
      return [
        ...all.map(({ store, row }) => ({ store, remove: row.id }) as Change),
        ...put,
        { store: 'meta', put: { id: trash, value: JSON.stringify({ at: Date.now(), blobs }) } },
      ];
    });
    return () =>
      this.write(async () => {
        if (!rows.length && !back) return [];
        if (rows.some(c => 'put' in c && c.store !== 'meta' && c.store !== 'blobs' && this[c.store].some(r => r.id === c.put.id))) throw new Changed();
        if (!(await readOne('meta', trash))) throw new Error('That can’t be brought back any more.');
        return [...rows, ...(back?.() ?? []), { store: 'meta', remove: trash }];
      });
  }

  /** Removes the media of anything deleted at least `age` ago. */
  emptyTrash(age = 0) {
    return this.#serial(async () => {
      const trash = await current().metadata('trash:');
      if (!trash.length) return;
      // A remote edit may have restored a previously discarded item. Its
      // recording is in use again even if an older undo marker remains.
      const version = await current().version();
      const { lessons, items, clips } = await readRows();
      const live = new Set([...lessons.flatMap(l => l.photos ?? []), ...items.map(i => i.image), ...clips.map(c => c.media)]
        .flatMap(ref => ref?.kind === 'blob' ? [ref.id] : []));
      const changes: Change[] = [];
      for (const { id, value } of trash) {
        const { at, blobs } = JSON.parse(String(value)) as { at: number; blobs: string[] };
        if (Date.now() - at < age) continue;
        for (const blob of blobs) if (!live.has(blob)) changes.push({ store: 'blobs', remove: blob });
        changes.push({ store: 'meta', remove: id });
      }
      await current().commit(changes, false, version);
      for (const change of changes) if (change.store === 'blobs' && 'remove' in change) releaseMedia({ kind: 'blob', id: change.remove });
    });
  }

  #dropMedia(ref: MediaRef | null): Change[] {
    if (ref?.kind !== 'blob') return [];
    releaseMedia(ref);
    return [{ store: 'blobs', remove: ref.id }];
  }
}

export const library = new Library();
