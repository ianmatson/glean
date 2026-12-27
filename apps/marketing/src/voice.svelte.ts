import { SvelteSet } from 'svelte/reactivity';
import type { PictureId } from './pictures';

// Safari only lets sound start inside a tap. Playing this first keeps the
// element allowed to play what arrives after the download.
const SILENCE = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQQAAACAgICA';
/** Every recording here is a second or two. One that takes this long isn't coming. */
const LIMIT = 10_000;
/** How long the page says that a sound didn't load. */
const NOTICE = 6_000;

/** One voice at a time, and only ever after a press. */
class Voice {
  /** Where on the page it is sounding, such as "table:lime". The same word can appear in several places. */
  at = $state<string | null>(null);
  failed = $state(false);
  /** Words heard so far. The page opens mid-lesson, with these two known. */
  heard = new SvelteSet<PictureId>(['lime', 'glass']);
  #element: HTMLAudioElement | null = null;
  #clips = new Map<PictureId, Promise<string>>();
  #turn: AbortController | null = null;
  #notice: ReturnType<typeof setTimeout> | undefined;

  // Read whole: Safari asks for byte ranges, which not every host answers.
  #clip(id: PictureId): Promise<string> {
    let clip = this.#clips.get(id);
    if (!clip) {
      clip = fetch(`/demo/${id}.wav`).then(async (response) => {
        if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) throw new Error('missing');
        return URL.createObjectURL(await response.blob());
      });
      this.#clips.set(id, clip);
      clip.catch(() => this.#clips.delete(id));
    }
    return clip;
  }

  /**
   * Whoever was speaking stops at once, before the new word has even arrived.
   * Resolves to true once it has been heard to the end, false if it didn't load
   * or something else took over. With a `rest`, its place stays lit for that
   * long afterward.
   */
  async play(id: PictureId, place: string, rest = 0): Promise<boolean> {
    this.stop();
    const { signal } = (this.#turn = new AbortController());
    this.at = place;
    if (!this.#element) {
      this.#element = new Audio(SILENCE);
      this.#element.play().catch(() => {});
    }
    const element = this.#element;
    try {
      element.src = await until(signal, this.#clip(id));
      await until(signal, sound(element, () => this.heard.add(id)));
      if (rest) await until(signal, new Promise((resolve) => setTimeout(resolve, rest)));
      this.at = null;
      return true;
    } catch (error) {
      if (signal.aborted) return false;
      this.stop();
      if (error instanceof DOMException && error.name === 'AbortError') return false; // cut off by a call, or by the device
      this.#clips.delete(id); // the next press asks for it again
      this.failed = true;
      this.#notice = setTimeout(() => (this.failed = false), NOTICE);
      return false;
    }
  }

  /** Each word in turn, with a moment to look before the next. */
  async playInOrder(ids: readonly PictureId[], place: (index: number) => string) {
    for (const [index, id] of ids.entries()) {
      if (!(await this.play(id, place(index), 700))) return;
    }
  }

  stop() {
    this.#turn?.abort();
    this.#element?.pause();
    this.at = null;
    this.failed = false;
    clearTimeout(this.#notice);
  }
}

/** Waits for something, but not past the end of its turn, and not forever. */
function until<T>(turn: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error('late')), LIMIT);
    turn.addEventListener('abort', () => reject(turn.reason), { once: true });
    work.then(resolve, reject).finally(() => clearTimeout(late));
  });
}

/** Plays what is loaded to its end. */
function sound(element: HTMLAudioElement, onstart: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    element.onended = () => resolve();
    element.onerror = () => reject(new Error('unplayable'));
    // Reaching the end counts as a pause too. Only one that comes earlier is an interruption.
    element.onpause = () => { if (element.paused && !element.ended) reject(new DOMException('Cut off', 'AbortError')); };
    element.play().then(onstart, reject);
  });
}

export const voice = new Voice();
