class Notice {
  message = $state('');
  #timer: ReturnType<typeof setTimeout> | undefined;

  show(message: string) {
    this.message = message;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => (this.message = ''), 7000);
  }
  clear() {
    clearTimeout(this.#timer);
    this.message = '';
  }
}

export const notice = new Notice();

/** Runs an action and tells the person, in place, if it didn't work. */
export async function attempt<T>(action: () => Promise<T>): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof DOMException && error.name === 'QuotaExceededError') notice.show('This device is out of space, so that was not saved.');
    else if (error instanceof Error && !(error instanceof DOMException)) notice.show(error.message);
    else notice.show('That didn’t work and nothing was changed. Try again.');
    return undefined;
  }
}
