import { commit, libraryName, readAll, readOne, type Change, type Store } from './db';
import { library, newId } from './library.svelte';
import { player } from './player.svelte';
import { stayAwake } from './wake';

// AAC first: every current browser can play it back after a restore.
const FORMATS = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'];
const SHORTEST = 0.4;
/** Seconds between copies to disk while a recording is still going. */
const EVERY = 5;
/** Each has a row of its own, so one never takes the place of another. */
const DRAFT = 'recording-draft';
const lockName = () => `${libraryName()}-recording`;

/** Where a take goes: onto an item, or into a story as a recording of its own. */
export interface Target {
  lessonId: string;
  itemId: string | null;
}

export interface Draft extends Target {
  id: string;
  type: string;
  parts: number;
  seconds: number;
  at: number;
  /** Still in memory when the disk wouldn't take it. */
  sound?: Blob;
  /** The row it was read from. */
  row?: string;
}

function explain(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError') return 'The microphone is turned off for Glean. Allow it in your browser settings, or import a sound file.';
  if (name === 'NotFoundError') return 'No microphone was found. You can import a sound file instead.';
  if (name === 'NotReadableError') return 'Another app is using the microphone. Close it and try again.';
  return 'Recording didn’t start. Try again, or import a sound file.';
}

const partId = (draft: Draft, part: number) => `draft-${draft.id}-${part}`;
const rowOf = (draft: Draft) => `${DRAFT}:${draft.id}`;
/** What's left in a library of recordings that never got saved, the oldest first. */
export async function draftsIn(library: Pick<Store, 'all'>, strict = false): Promise<Draft[]> {
  const rows = (await library.all('meta')).filter(({ id }) => id.startsWith(DRAFT));
  const drafts = rows.flatMap(({ id, value }): Draft[] => {
    try {
      const draft = JSON.parse(String(value)) as Draft;
      if (!draft?.id || !Number.isSafeInteger(draft.parts) || draft.parts < 1) throw new Error('Incomplete recording metadata');
      return [{ ...draft, row: id }];
    } catch (error) {
      // A migration may remove its source. It must account for every draft.
      if (strict) throw error;
      return [];
    }
  });
  return drafts.sort((a, b) => a.at - b.at);
}
const place = ({ row: _, ...draft }: Draft): Change => ({ store: 'meta', put: { id: rowOf(draft), value: JSON.stringify(draft) } });
/** Takes one along to the library that's open. */
export async function bringDraft(draft: Draft, from: Store) {
  const parts = await Promise.all(Array.from({ length: draft.parts }, async (_, part): Promise<Change> => {
    const put = await from.one('blobs', partId(draft, part));
    if (!put) throw new Error('Missing recording part');
    return { store: 'blobs', put };
  }));
  await commit([...parts, place(draft)], true);
}
const clearing = (draft: Draft): Change[] => [
  ...Array.from({ length: draft.parts }, (_, part): Change => ({ store: 'blobs', remove: partId(draft, part) })),
  { store: 'meta', remove: draft.row ?? rowOf(draft) },
];

class Recorder {
  phase = $state<'idle' | 'asking' | 'recording' | 'paused' | 'saving'>('idle');
  target = $state.raw<Target | null>(null);
  seconds = $state(0);
  /** How loud it is right now, 0 to 1. */
  level = $state(0);
  error = $state('');
  /** Recordings that were cut off before they could be saved. Any that are only in memory come first. */
  #cutOff = $state.raw<Draft[]>([]);

  #recorder: MediaRecorder | null = null;
  #turn = 0;
  #keep = true;
  #finished: Promise<string | null> = Promise.resolve(null);

  get supported() {
    return typeof MediaRecorder !== 'undefined' && !!globalThis.navigator?.mediaDevices?.getUserMedia;
  }

  get busy() {
    return this.phase !== 'idle';
  }

  /** The one to ask about. The next follows once that's settled. */
  get rescued(): Draft | null {
    return this.#cutOff[0] ?? null;
  }

  isFor = (itemId: string) => this.busy && this.target?.itemId === itemId;

  async start(target: Target) {
    if (this.busy) return;
    player.stop();
    const turn = ++this.#turn;
    this.error = '';
    this.target = target;
    this.seconds = 0;
    this.level = 0;
    this.phase = 'asking';
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (turn !== this.#turn) return stream.getTracks().forEach((track) => track.stop());
      this.#capture(stream, target);
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      if (turn !== this.#turn) return;
      this.phase = 'idle';
      this.error = explain(error);
    }
  }

  #capture(stream: MediaStream, target: Target) {
    const mimeType = FORMATS.find((format) => MediaRecorder.isTypeSupported(format));
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const chunks: Blob[] = [];
    const type = () => (recorder.mimeType || chunks[0]?.type || 'audio/webm').split(';')[0]!;

    const context = new AudioContext();
    void context.resume().catch(() => {}); // only shows how loud it is
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    // Timed here, because the recorder may stop by itself when a call comes in.
    let since: number | null = performance.now();
    let before = 0;
    const elapsed = () => before + (since === null ? 0 : (performance.now() - since) / 1000);
    const halt = () => {
      before = elapsed();
      since = null;
    };
    this.#ending = halt;
    const ticker = setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      const peak = since === null ? 0 : samples.reduce((max, sample) => Math.max(max, Math.abs(sample - 128)), 0) / 128;
      // Quick to rise and slow to fall, the way a voice looks.
      this.level = Math.max(peak, this.level * 0.82);
      this.seconds = elapsed();
    }, 60);

    const draft: Draft = { ...target, id: newId(), type: '', parts: 0, seconds: 0, at: Date.now() };
    const safe = this.#copy(draft, chunks, type, elapsed);
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
      safe.more();
    };
    recorder.onpause = () => {
      halt();
      this.phase = 'paused';
    };
    recorder.onresume = () => {
      since = performance.now();
      this.phase = 'recording';
    };
    const sleep = stayAwake();
    let release = () => {};
    // Held for as long as this tab is recording, so another one leaves its draft alone.
    void globalThis.navigator?.locks?.request(lockName(), () => new Promise<void>((resolve) => (release = resolve))).catch(() => {});

    this.#keep = true;
    this.#finished = new Promise((resolve) => {
      recorder.onstop = async () => {
        clearInterval(ticker);
        stream.getTracks().forEach((track) => track.stop());
        void context.close();
        const seconds = (this.seconds = elapsed());
        const sound = new Blob(chunks, { type: type() });
        this.phase = 'saving';
        let saved: string | null = null;
        try {
          await safe.done();
          if (!this.#keep) await commit(clearing(draft));
          else if (seconds < SHORTEST || !sound.size) {
            this.error = 'That was too short to keep. Tap once to start and again to stop.';
            await commit(clearing(draft));
          } else {
            saved = await this.#store(target, sound, seconds);
            await commit(clearing(draft)).catch(() => {});
          }
        } catch (error) {
          this.error = error instanceof DOMException && error.name === 'QuotaExceededError' ? 'This device is out of space. Make some room, then keep the recording.' : error instanceof Error && !(error instanceof DOMException) ? error.message : 'The recording could not be saved. Try again.';
          this.#cutOff = [{ ...draft, type: type(), seconds, sound }, ...this.#cutOff];
        }
        sleep();
        release();
        this.#recorder = null;
        this.level = 0;
        this.phase = 'idle';
        resolve(saved);
      };
    });
    // A call or an unplugged microphone ends the track; keep what was captured.
    stream.getAudioTracks()[0]?.addEventListener('ended', () => void this.stop());
    recorder.start(1000);
    this.#recorder = recorder;
    this.phase = 'recording';
  }

  /** Notes how long it was before the recorder winds down. */
  #ending: () => void = () => {};

  #store({ lessonId, itemId }: Target, sound: Blob, seconds: number): Promise<string> {
    return itemId ? library.addClip(itemId, sound, 'recorded', seconds) : library.addTelling(lessonId, sound, 'recorded', seconds);
  }

  /** Copies what's been said to disk every few seconds, in pieces, so a crash loses little. */
  #copy(draft: Draft, chunks: Blob[], type: () => string, elapsed: () => number) {
    let copied = 0;
    let last = 0;
    let full = false;
    let queue: Promise<unknown> = Promise.resolve();
    return {
      more: () => {
        if (full || elapsed() - last < EVERY || copied === chunks.length) return;
        last = elapsed();
        const fresh = chunks.slice(copied);
        copied = chunks.length;
        queue = queue
          .then(async () => {
            const data = await new Blob(fresh).arrayBuffer();
            Object.assign(draft, { type: type(), seconds: last });
            await commit([
              { store: 'blobs', put: { id: partId(draft, draft.parts), type: draft.type, data } },
              place({ ...draft, parts: draft.parts + 1 }),
            ]);
            draft.parts++;
          })
          .catch(() => (full = true)); // the recording itself is still in memory
      },
      done: () => queue,
    };
  }

  pause() {
    if (this.#recorder?.state === 'recording') this.#recorder.pause();
  }

  resume() {
    if (this.#recorder?.state === 'paused') this.#recorder.resume();
  }

  /** Stops and keeps the take. Safe to call at any time. Gives the new clip, or story recording. */
  async stop(): Promise<string | null> {
    if (this.phase === 'asking') {
      this.#turn++;
      this.phase = 'idle';
      return null;
    }
    if (this.#recorder && this.#recorder.state !== 'inactive') {
      this.#ending();
      this.#recorder.stop();
    }
    return this.#finished;
  }

  /** Stops without keeping it. */
  async cancel() {
    this.#keep = false;
    await this.stop();
  }

  /** Looks for recordings that never got saved. */
  async recover() {
    const locks = globalThis.navigator?.locks;
    const held = (await locks?.query?.().catch(() => null))?.held?.some((lock) => lock.name === lockName());
    // Another tab may still be making it. Once that tab is done, or gone, there may be something to keep.
    if (held) await locks!.request(lockName(), { mode: 'shared' }, () => {});
    if (this.busy) return;
    const found = await draftsIn({ all: readAll });
    this.#cutOff = [...this.#cutOff, ...found.filter(({ id }) => !this.#cutOff.some((known) => known.id === id))];
  }

  /** Puts a rescued recording where it was going. */
  async keepRescued(): Promise<string | null> {
    const draft = this.rescued;
    if (!draft) return null;
    if (!library.lesson(draft.lessonId) || (draft.itemId && !library.item(draft.itemId))) throw new Error('The lesson this was for has been deleted, so there is nowhere to keep it.');
    let { sound } = draft;
    if (!sound) {
      const parts = await Promise.all(Array.from({ length: draft.parts }, (_, part) => readOne('blobs', partId(draft, part))));
      sound = new Blob(parts.flatMap((part) => (part ? [part.data] : [])), { type: draft.type });
    }
    if (!sound.size) {
      await this.#drop(draft);
      throw new Error('There was nothing left of that recording.');
    }
    const id = await this.#store(draft, sound, draft.seconds);
    await commit(clearing(draft)).catch(() => {});
    this.#settled(draft);
    return id;
  }

  async dropRescued() {
    if (this.rescued) await this.#drop(this.rescued);
  }

  async #drop(draft: Draft) {
    await commit(clearing(draft));
    this.#settled(draft);
  }

  #settled(draft: Draft) {
    this.#cutOff = this.#cutOff.filter((other) => other.id !== draft.id);
  }
}

export const recorder = new Recorder();
