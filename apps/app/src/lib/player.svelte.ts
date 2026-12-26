import { mediaUrl } from './media';
import type { Clip } from './types';

// Safari only lets sound start inside a tap. Playing this first, before any
// waiting, keeps the element allowed to play what follows.
const SILENCE = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQQAAACAgICA';

class Player {
  /** Id of the clip being played. */
  current = $state<string | null>(null);
  /** How far through it is, 0 to 1. */
  progress = $state(0);
  error = $state('');
  #element: HTMLAudioElement | null = null;
  #turn = 0;

  /** Call from a tap handler so later sounds may start by themselves. */
  unlock() {
    if (this.#element) return this.#element;
    this.#element = new Audio(SILENCE);
    this.#element.play().catch(() => {});
    return this.#element;
  }

  /** Resolves true when the clip played to its end, false if it was cut short. */
  async play(clip: Clip): Promise<boolean> {
    const element = this.unlock();
    const turn = ++this.#turn;
    this.error = '';
    this.current = clip.id;
    this.progress = 0;
    try {
      const url = await mediaUrl(clip.media);
      if (turn !== this.#turn) return false;
      element.src = url;
      const ended = new Promise<boolean>((resolve, reject) => {
        element.onended = () => resolve(true);
        element.onpause = () => !element.ended && resolve(false);
        element.onerror = () => reject(new Error('This browser can’t play this sound file.'));
      });
      ended.catch(() => {});
      await element.play();
      this.#follow(element, clip, turn);
      return await ended;
    } catch (error) {
      if (turn !== this.#turn) return false;
      const blocked = error instanceof DOMException && error.name === 'NotAllowedError';
      this.error = blocked ? 'Tap play to hear it.' : error instanceof Error && !(error instanceof DOMException) ? error.message : 'This sound could not be played.';
      return false;
    } finally {
      if (turn === this.#turn) this.current = null;
    }
  }

  #follow(element: HTMLAudioElement, clip: Clip, turn: number) {
    if (turn !== this.#turn || this.current !== clip.id) return;
    // Browser recordings often don't know their own length.
    const length = Number.isFinite(element.duration) ? element.duration : clip.seconds;
    if (length) this.progress = Math.min(1, element.currentTime / length);
    requestAnimationFrame(() => this.#follow(element, clip, turn));
  }

  async playAll(clips: Clip[]) {
    for (const clip of clips) if (!(await this.play(clip))) return;
  }

  toggle(clip: Clip) {
    if (this.current === clip.id) this.stop();
    else void this.play(clip);
  }

  stop() {
    this.#turn++;
    this.current = null;
    this.error = '';
    this.#element?.pause();
  }
}

export const player = new Player();
