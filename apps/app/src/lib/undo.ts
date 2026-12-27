/** Steps back and forth through edits. A run of quick ones, like typing, counts as one. */
export class History<T> {
  #back: T[] = [];
  #on: T[] = [];
  #last = -Infinity;

  /** Remembers how things were just before a change. */
  note(before: T, quick = false, now = Date.now()) {
    if (!quick || now - this.#last > 1000 || !this.#back.length) this.#back.push(before);
    if (this.#back.length > 200) this.#back.shift();
    this.#last = quick ? now : -Infinity;
    this.#on = [];
  }

  undo(now: T): T | undefined {
    return this.#step(this.#back, this.#on, now);
  }

  redo(now: T): T | undefined {
    return this.#step(this.#on, this.#back, now);
  }

  #step(from: T[], to: T[], now: T) {
    const found = from.pop();
    if (found !== undefined) to.push(now);
    this.#last = -Infinity;
    return found;
  }
}
