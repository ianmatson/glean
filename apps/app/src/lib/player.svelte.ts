import { useMedia } from './media';
import type { Clip, MediaRef } from './types';

// Safari only lets an element make a sound inside a tap, until it has once been
// allowed to. Playing this first, before any waiting, gets that over with.
const SILENCE = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQQAAACAgICA';

/** What a lock screen shows, and what its buttons do. */
export interface Showing {
  title: string;
  by?: string;
  art?: MediaRef | null;
  previous?: () => void;
  next?: () => void;
}

export interface Span {
  from?: number;
  to?: number;
}

/** A quiet WAV of an exact length. Sound that plays keeps a locked phone going; a timer doesn't. */
function quiet(seconds: number): string {
  const rate = 8000;
  const size = Math.max(1, Math.round(seconds * rate));
  const bytes = new Uint8Array(44 + size).fill(128);
  const view = new DataView(bytes.buffer);
  const word = (at: number, text: string) => [...text].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)));
  word(0, 'RIFF');
  view.setUint32(4, 36 + size, true);
  word(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  word(36, 'data');
  view.setUint32(40, size, true);
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}

/** One sound at a time, everywhere in the app. Starting another replaces it. */
class Player {
  /** Id of the clip that's loaded: playing, paused or just finished. */
  current = $state<string | null>(null);
  playing = $state(false);
  /** True during a pause left for the learner to speak. */
  resting = $state(false);
  time = $state(0);
  /** In seconds. Zero until it's known. */
  length = $state(0);
  /** The browser wants a tap before it will make a sound. */
  blocked = $state(false);
  error = $state('');

  #element: HTMLAudioElement | null = null;
  #allowed = false;
  #loaded: string | null = null;
  #release: (() => void) | null = null;
  #done: ((whole: boolean) => void) | null = null;
  #until = Infinity;
  #rate = 1;
  #turn = 0;
  #frame = 0;
  #showing: (() => void) | null = null;

  /**
   * Call from a click, so later sounds may start by themselves. Nothing earlier in a tap
   * counts everywhere: a finger coming down doesn't. Asks each time, until it's allowed.
   */
  unlock(): HTMLAudioElement {
    const element = (this.#element ??= this.#create());
    if (this.#allowed || this.#loaded) return element;
    element.src = SILENCE;
    element.play().then(
      () => (this.#allowed = true),
      // Being cut short by the real sound means it was allowed.
      (error) => (this.#allowed ||= !(error instanceof DOMException && error.name === 'NotAllowedError')),
    );
    return element;
  }

  #create(): HTMLAudioElement {
    const element = new Audio();
    const mine = () => this.#loaded !== null;
    element.onplaying = () => {
      this.#allowed = true;
      if (!mine()) return;
      this.playing = true;
      this.#follow();
    };
    // Also fires when a call or unplugged headphones stop the sound.
    element.onpause = () => {
      if (mine() && element.paused && !element.ended) this.playing = false;
    };
    element.onended = () => mine() && this.#finish();
    element.ontimeupdate = () => mine() && this.#read();
    element.ondurationchange = () => {
      if (mine() && Number.isFinite(element.duration)) this.length = element.duration;
    };
    element.onerror = () => {
      if (!mine()) return;
      this.error = 'This browser can’t play this sound file.';
      this.#loaded = null;
      this.#settle(false);
    };
    return element;
  }

  /** Resolves true once it has played through, false if something cut it short. Pausing is neither. */
  play(clip: Clip, { from = 0, to = Infinity }: Span = {}): Promise<boolean> {
    if (this.#loaded === clip.id) return this.#begin(clip.id, from, to);
    return this.#begin(clip.id, from, to, () => {
      const file = useMedia(clip.media);
      return { url: file.url, release: file.release, seconds: clip.seconds };
    });
  }

  /** Leaves a silence, as long as asked, that can be paused and skipped like sound. */
  rest(seconds: number): Promise<boolean> {
    if (seconds <= 0) return Promise.resolve(true);
    const clip = this.current;
    const done = this.#begin('rest', 0, Infinity, () => {
      const url = quiet(seconds);
      return { url: Promise.resolve(url), release: () => URL.revokeObjectURL(url), seconds };
    });
    this.resting = true;
    this.current = clip;
    return done;
  }

  #begin(id: string, from: number, to: number, load?: () => { url: Promise<string>; release: () => void; seconds: number | null }): Promise<boolean> {
    if (load) this.#loaded = null;
    const element = this.unlock();
    this.#settle(false);
    const turn = ++this.#turn;
    this.error = '';
    this.blocked = false;
    this.resting = false;
    this.current = id;
    this.time = from;
    this.#until = to;
    this.playing = true; // shown at once: a tap should never feel ignored
    const done = new Promise<boolean>((resolve) => (this.#done = resolve));
    void this.#start(element, turn, from, load);
    return done;
  }

  async #start(element: HTMLAudioElement, turn: number, from: number, load?: () => { url: Promise<string>; release: () => void; seconds: number | null }) {
    let file: ReturnType<NonNullable<typeof load>> | undefined;
    try {
      if (load) {
        element.pause();
        file = load();
        this.length = file.seconds ?? 0;
        const url = await file.url;
        if (turn !== this.#turn) return file.release();
        this.#release?.();
        this.#release = file.release;
        element.src = url;
        this.#loaded = this.resting ? 'rest' : this.current;
      }
      element.playbackRate = element.defaultPlaybackRate = this.resting ? 1 : this.#rate;
      if (load ? from > 0 : true) element.currentTime = from;
      await element.play();
    } catch (error) {
      if (turn !== this.#turn) return;
      const name = error instanceof DOMException ? error.name : '';
      if (name === 'AbortError') return; // paused before it could start
      this.playing = false;
      if (name === 'NotAllowedError') this.blocked = true;
      else {
        this.error = !name && error instanceof Error ? error.message : 'This sound could not be played.';
        this.#loaded = null;
      }
      this.#settle(false);
    }
  }

  #settle(whole: boolean) {
    const done = this.#done;
    this.#done = null;
    done?.(whole);
  }

  #finish() {
    this.playing = false;
    this.resting = false;
    if (this.#until === Infinity) this.time = this.length || this.time;
    this.#until = Infinity;
    this.#settle(true);
  }

  #read() {
    const element = this.#element!;
    this.time = element.currentTime;
    if (this.playing && this.time >= this.#until) {
      element.pause();
      this.#finish();
    }
  }

  // Smooth while someone is looking. `timeupdate` covers a hidden page.
  #follow() {
    cancelAnimationFrame(this.#frame);
    const step = () => {
      if (!this.playing) return;
      if (this.#loaded) this.#read();
      this.#frame = requestAnimationFrame(step);
    };
    this.#frame = requestAnimationFrame(step);
  }

  pause() {
    this.#element?.pause();
    this.playing = false;
  }

  /** Carries on from where it was, or from the start once it has ended. */
  async resume() {
    const element = this.#element;
    if (!element || !this.#loaded) return;
    this.blocked = false;
    try {
      await element.play();
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotAllowedError') this.blocked = true;
    }
  }

  /** For a transport: play, pause, carry on. */
  toggle(clip: Clip) {
    if (this.current !== clip.id || this.#loaded !== clip.id || !this.#done) void this.play(clip, { from: this.current === clip.id && this.time < this.length - 0.15 ? this.time : 0 });
    else if (this.playing) this.pause();
    else void this.resume();
  }

  /** For a short sound: play it from the start, or stop it. */
  tap(clip: Clip) {
    if (this.isOn(clip.id)) this.stop();
    else void this.play(clip);
  }

  isOn = (clipId: string | undefined) => !!clipId && this.playing && !this.resting && this.current === clipId;

  /** Moves within the clip that's loaded, whether or not it's playing. */
  seek(seconds: number) {
    const element = this.#element;
    if (!element || !this.#loaded || this.resting) return;
    const at = Math.max(0, Math.min(seconds, this.length ? this.length - 0.02 : seconds));
    if (at > this.#until) this.#until = Infinity;
    element.currentTime = at;
    this.time = at;
  }

  skip(by: number) {
    this.seek(this.time + by);
  }

  /** Gets a clip ready without playing it, so a long recording can be scrubbed first. */
  async open(clip: Clip, at = 0) {
    if (this.current === clip.id && this.#loaded === clip.id) return;
    this.stop();
    const turn = this.#turn;
    const element = this.unlock();
    this.current = clip.id;
    this.length = clip.seconds ?? 0;
    this.time = at;
    const file = useMedia(clip.media);
    try {
      const url = await file.url;
      if (turn !== this.#turn) return file.release();
      this.#release?.();
      this.#release = file.release;
      element.src = url;
      element.playbackRate = element.defaultPlaybackRate = this.#rate;
      this.#loaded = clip.id;
      if (at) element.currentTime = at;
    } catch (error) {
      file.release();
      if (turn === this.#turn) this.error = error instanceof Error ? error.message : 'This sound could not be opened.';
    }
  }

  get rate() {
    return this.#rate;
  }

  set rate(rate: number) {
    this.#rate = rate;
    if (this.#element && !this.resting) this.#element.playbackRate = this.#element.defaultPlaybackRate = rate;
  }

  stop() {
    this.#turn++;
    this.#loaded = null;
    this.current = null;
    this.playing = false;
    this.resting = false;
    this.blocked = false;
    this.time = 0;
    this.length = 0;
    this.#until = Infinity;
    this.#element?.pause();
    this.#release?.();
    this.#release = null;
    this.#settle(false);
  }

  /** Puts something useful on the lock screen for as long as it's wanted. */
  show(showing: Showing): () => void {
    const session = globalThis.navigator?.mediaSession;
    if (!session || typeof MediaMetadata === 'undefined') return () => {};
    this.#showing?.();
    let live = true;
    const art = showing.art ? useMedia(showing.art, 'small') : null;
    const describe = (artwork: MediaImage[] = []) => live && (session.metadata = new MediaMetadata({ title: showing.title, artist: showing.by ?? '', album: 'Glean', artwork }));
    describe();
    art?.url.then((src) => describe([{ src, sizes: '440x440', type: 'image/jpeg' }]), () => {});
    const on = (action: MediaSessionAction, run: MediaSessionActionHandler | null) => {
      try {
        session.setActionHandler(action, run);
      } catch {
        // Not every browser knows every button.
      }
    };
    on('play', () => void this.resume());
    on('pause', () => this.pause());
    on('seekbackward', (details) => this.skip(-(details.seekOffset ?? 5)));
    on('seekforward', (details) => this.skip(details.seekOffset ?? 5));
    on('seekto', (details) => details.seekTime !== undefined && this.seek(details.seekTime));
    on('previoustrack', showing.previous ?? null);
    on('nexttrack', showing.next ?? null);
    const stop = () => {
      if (!live) return;
      live = false;
      art?.release();
      if (this.#showing !== stop) return;
      this.#showing = null;
      session.metadata = null;
      for (const action of ['play', 'pause', 'seekbackward', 'seekforward', 'seekto', 'previoustrack', 'nexttrack'] as const) on(action, null);
    };
    this.#showing = stop;
    return stop;
  }
}

export const player = new Player();
