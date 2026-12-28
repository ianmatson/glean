import { library, type Undo } from './library.svelte';
import { report } from '../../../../packages/telemetry/browser';

interface Note {
  id: number;
  message: string;
  undo?: Undo;
}

const SHORT = 6000;
/** For what can be taken back, and for what takes longer to read. */
const LONG = 10_000;

class Notice {
  note = $state.raw<Note | null>(null);
  /** Sheets that are open. Nothing behind one can be tapped, so messages move inside. */
  sheets = $state(0);
  #timer: ReturnType<typeof setTimeout> | undefined;
  #count = 0;

  show(message: string, undo?: Undo) {
    this.note = { id: ++this.#count, message, undo };
    this.wait();
  }

  /** Starts, or starts again, the time it stays. */
  wait() {
    clearTimeout(this.#timer);
    const { undo, message = '' } = this.note ?? {};
    this.#timer = setTimeout(() => (this.note = null), undo || message.length > 80 ? LONG : SHORT);
  }

  /** Stays while someone is reaching for it. */
  hold() {
    clearTimeout(this.#timer);
  }

  clear() {
    clearTimeout(this.#timer);
    this.note = null;
  }

  async undo() {
    const { undo } = this.note ?? {};
    this.clear();
    if (undo) await attempt(undo);
  }
}

export const notice = new Notice();

/** Runs an action and tells the person, in place, if it didn't work. */
export async function attempt<T>(action: () => Promise<T>): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    report('action', error);
    notice.show(explain(error));
    return undefined;
  }
}

export function explain(error: unknown): string {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return 'This device is out of space, so that was not saved.';
  if (error instanceof Error && !(error instanceof DOMException)) return error.message;
  return 'That didn’t work and nothing was changed. Try again.';
}

/** Deletes something at once and offers it back for a little while. */
export async function discard(message: string, action: () => Promise<Undo>) {
  const undo = await attempt(action);
  if (!undo) return;
  notice.show(message, undo);
  setTimeout(() => void library.emptyTrash(LONG + 20_000).catch(() => {}), LONG + 25_000);
}

/** Saves one written field of an item, whichever item is showing by the time it's called. */
export const writes = (id: string, field: 'cue' | 'expression' | 'note') => (value: string) => void attempt(() => library.updateItem(id, () => ({ [field]: value })));
