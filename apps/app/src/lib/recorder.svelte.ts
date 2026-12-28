import { commit, libraryName, current, readOne, type Change, type Store } from './db';
import { library, newId } from './library.svelte';
import { player } from './player.svelte';
import { LARGEST_FILE } from './library-format';
import { storageCopy } from './storage-copy';
import { stayAwake } from './wake';
import { report, track } from '../../../../packages/telemetry/browser';

// AAC first: every current browser can play it back after a restore.
const FORMATS = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'];
const SHORTEST = 0.4;
// Leave headroom for delayed data events and the encoder's final flush. Also
// rotate by elapsed time in case a browser only emits data when stopped.
const PART_BYTES = 32 * 1024 * 1024;
const PART_SECONDS = 60 * 60;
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
export async function draftsIn(library: Pick<Store, 'metadata'>, strict = false): Promise<Draft[]> {
  const rows = await library.metadata(DRAFT);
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
  savedParts = $state(0);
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
    this.savedParts = 0;
    this.level = 0;
    this.phase = 'asking';
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (turn !== this.#turn) return stream.getTracks().forEach((track) => track.stop());
      this.#capture(stream, target);
      track('recording_started');
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      if (turn !== this.#turn) return;
      this.phase = 'idle';
      report('record', error);
      this.error = explain(error);
    }
  }

  #capture(stream: MediaStream, target: Target) {
    const mimeType = FORMATS.find((format) => MediaRecorder.isTypeSupported(format));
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
    // A MediaRecorder timeslice need not be a valid audio file on its own.
    // Close each container normally, starting its successor on the same
    // microphone first. Never split, decode or re-encode the recorded bytes.
    let rotate = () => {};
    let last: string | null = null;
    let saves = Promise.resolve();
    let finish!: (id: string | null) => void;
    this.#finished = new Promise(resolve => (finish = resolve));
    let failed = false;
    let closing = false;
    let continued = false;
    const sleep = stayAwake();
    let release!: () => void;
    const held = new Promise<void>(resolve => (release = resolve));
    const ticker = setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      let peak = 0;
      for (const v of samples) peak = Math.max(peak, Math.abs(v - 128) / 128);
      this.level = Math.max(peak, this.level * 0.82);
      this.seconds = elapsed();
      rotate();
    }, 60);

    const close = async () => {
      closing = true;
      halt();
      clearInterval(ticker);
      this.phase = 'saving';
      stream.getTracks().forEach(track => track.stop());
      void context.close();
      await saves;
      sleep();
      release();
      this.#recorder = null;
      this.#ending = () => {};
      this.phase = 'idle';
      this.target = null;
      this.level = 0;
      this.seconds = 0;
      this.savedParts = 0;
      finish(failed ? null : last);
    };

    const begin = () => {
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];
      let bytes = 0;
      const start = elapsed();
      let end: number | undefined;
      const duration = () => (end ?? elapsed()) - start;
      const type = () => (recorder.mimeType || chunks[0]?.type || 'audio/webm').split(';')[0]!;
      const draft: Draft = { ...target, id: newId(), type: '', parts: 0, seconds: 0, at: Date.now() };
      const safe = this.#copy(draft, chunks, type, duration);
      let flushed!: () => void;
      const stopped = new Promise<void>(resolve => (flushed = resolve));
      const rollover = () => {
        if (closing || this.#recorder !== recorder || recorder.state !== 'recording'
          || (bytes < PART_BYTES && duration() < PART_SECONDS)) return;
        end = elapsed();
        try {
          begin();
          continued = true;
        } catch {
          // The current recorder still owns the stream. Finish it normally.
          this.error = storageCopy.failed;
          failed = true;
        }
        recorder.stop();
      };
      recorder.ondataavailable = (event) => {
        if (event.data.size) {
          chunks.push(event.data);
          bytes += event.data.size;
        }
        safe.more();
        rollover();
      };
      recorder.onpause = () => {
        if (this.#recorder !== recorder || closing) return;
        halt();
        this.phase = 'paused';
      };
      recorder.onresume = () => {
        if (this.#recorder !== recorder || closing) return;
        since = performance.now();
        this.phase = 'recording';
      };
      recorder.onerror = () => {
        this.error = storageCopy.interrupted;
        failed = true;
        void this.stop();
      };
      recorder.onstop = () => {
        end ??= elapsed();
        flushed();
        if (this.#recorder === recorder) void close();
      };
      recorder.start(1000);
      this.#recorder = recorder;
      rotate = rollover;

      // Different encoders can finish out of order. Commit in capture order,
      // and let stop/sign-out wait for every part before changing accounts.
      saves = saves.then(async () => {
        await stopped;
        const seconds = duration();
        const sound = new Blob(chunks, { type: type() });
        const automatic = this.#recorder !== recorder;
        try {
          await safe.done();
          if (!this.#keep) await commit(clearing(draft));
          else if (!sound.size || (!continued && seconds < SHORTEST)) {
            if (!continued && !failed) this.error = 'That was too short to keep. Tap once to start and again to stop.';
            await commit(clearing(draft));
          } else {
            last = await this.#store(draft, sound, seconds);
            track('recording_saved');
            if (automatic) this.savedParts++;
          }
        } catch (error) {
          report('record', error);
          this.error = error instanceof DOMException && error.name === 'QuotaExceededError' ? 'This device is out of space. Make some room, then keep the recording.' : error instanceof Error && !(error instanceof DOMException) ? error.message : 'The recording could not be saved. Try again.';
          // Sign-out must see any take that only exists in memory first.
          const pending = this.#cutOff.filter(take => take.sound);
          const stored = this.#cutOff.filter(take => !take.sound);
          this.#cutOff = [...pending, { ...draft, type: type(), seconds, sound }, ...stored];
          failed = true;
          if (!closing) void this.stop();
        }
      });
    };

    this.#keep = true;
    try {
      begin();
    } catch (error) {
      void close();
      throw error;
    }
    // Hold the lock until the last transaction, including an automatic split.
    // A different tab can hold the lock longer than this entire take.
    void globalThis.navigator?.locks?.request(lockName(), () => held).catch(() => {});
    stream.getAudioTracks()[0]?.addEventListener('ended', () => {
      if (!closing) {
        failed = true;
        this.error = storageCopy.interrupted;
        void this.stop();
      }
    }, { once: true });
    this.phase = 'recording';
  }

  #ending = () => {};

  #store(draft: Draft, sound: Blob, seconds: number): Promise<string> {
    if (sound.size > LARGEST_FILE) throw new Error(storageCopy.tooLong);
    // Remove the recoverable draft in the same durable transaction that
    // publishes the clip. A restart sees either the draft or the final take.
    return draft.itemId
      ? library.addClip(draft.itemId, sound, 'recorded', seconds, clearing(draft))
      : library.addTelling(draft.lessonId, sound, 'recorded', seconds, '', clearing(draft));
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
        const seconds = last;
        const fresh = chunks.slice(copied);
        copied = chunks.length;
        queue = queue
          .then(async () => {
            const data = await new Blob(fresh).arrayBuffer();
            Object.assign(draft, { type: type(), seconds });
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
    const found = await draftsIn(current());
    this.#cutOff = [...this.#cutOff, ...found.filter(({ id }) => !this.#cutOff.some((known) => known.id === id))];
  }

  async #audio(draft: Draft): Promise<Blob> {
    if (draft.sound) return draft.sound;
    const chunks: Blob[] = [];
    for (let i = 0; i < draft.parts; i++) {
      const part = await readOne('blobs', partId(draft, i));
      if (!part) throw new Error(storageCopy.missingPart);
      chunks.push(new Blob([part.data]));
    }
    return new Blob(chunks, { type: draft.type });
  }

  /** A local way out even when a delayed final event is too big for sync. */
  async saveRescuedAudio() {
    const draft = this.rescued;
    if (!draft) return;
    const audio = await this.#audio(draft);
    const ext = audio.type.includes('mp4') ? 'm4a' : 'webm';
    const url = URL.createObjectURL(audio);
    Object.assign(document.createElement('a'), { href: url, download: 'glean-' + draft.at + '.' + ext }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  /** Puts a rescued recording where it was going. */
  async keepRescued(): Promise<string | null> {
    const draft = this.rescued;
    if (!draft) return null;
    if (!library.lesson(draft.lessonId) || (draft.itemId && !library.item(draft.itemId))) throw new Error('The lesson this was for has been deleted, so there is nowhere to keep it.');
    const sound = await this.#audio(draft);
    if (!sound.size) {
      await this.#drop(draft);
      throw new Error('There was nothing left of that recording.');
    }
    const id = await this.#store(draft, sound, draft.seconds);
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
