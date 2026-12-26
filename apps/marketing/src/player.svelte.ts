import type { Word } from './dial';

// Safari only lets sound start inside a tap. Playing this first keeps the
// element allowed to play what arrives after the download.
const SILENCE = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQQAAACAgICA';

/** One voice at a time, and only ever after a press. */
class Player {
  /** Which dial is playing. The same word can appear twice on the page. */
  current = $state<string | null>(null);
  /** How far through it is, 0 to 1. */
  progress = $state(0);
  failed = $state(false);
  #element: HTMLAudioElement | null = null;
  #urls = new Map<string, Promise<string>>();
  #turn = 0;

  // Read whole: Safari asks for byte ranges, which not every host answers.
  #url(id: string): Promise<string> {
    let url = this.#urls.get(id);
    if (!url) {
      url = fetch(`/demo/${id}.wav`).then(async (response) => {
        if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) throw new Error('missing');
        return URL.createObjectURL(await response.blob());
      });
      this.#urls.set(id, url);
      url.catch(() => this.#urls.delete(id));
    }
    return url;
  }

  async play(dial: string, { id }: Word) {
    const turn = ++this.#turn;
    this.failed = false;
    this.current = dial;
    this.progress = 0;
    if (!this.#element) {
      this.#element = new Audio(SILENCE);
      this.#element.play().catch(() => {});
    }
    const element = this.#element;
    try {
      const url = await this.#url(id);
      if (turn !== this.#turn) return;
      element.src = url;
      element.onended = () => turn === this.#turn && this.stop();
      await element.play();
      const follow = () => {
        if (turn !== this.#turn) return;
        if (element.duration) this.progress = element.currentTime / element.duration;
        requestAnimationFrame(follow);
      };
      follow();
    } catch {
      if (turn !== this.#turn) return;
      this.stop();
      this.failed = true;
    }
  }

  toggle(dial: string, word: Word) {
    if (this.current === dial) this.stop();
    else void this.play(dial, word);
  }

  stop() {
    this.#turn++;
    this.current = null;
    this.#element?.pause();
  }
}

export const player = new Player();
