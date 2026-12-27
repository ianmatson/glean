/** How much of the page a phone's keyboard covers, in pixels. In CSS it's `--keyboard`. */
class Keyboard {
  height = $state(0);

  constructor() {
    const view = globalThis.window?.visualViewport;
    if (!view) return;
    const measure = () => {
      // Zooming in shrinks the view as well, but then nothing is covered.
      const height = view.scale > 1.05 ? 0 : Math.max(0, Math.round(innerHeight - view.height - view.offsetTop));
      if (height === this.height) return;
      this.height = height;
      document.documentElement.style.setProperty('--keyboard', `${height}px`);
    };
    view.addEventListener('resize', measure);
    view.addEventListener('scroll', measure);
  }

  /** Runs `then` each time a keyboard has come up, changed or gone. */
  moved(then: () => void) {
    const view = window.visualViewport;
    const changed = () => view!.scale > 1.05 || then();
    view?.addEventListener('resize', changed);
    return () => view?.removeEventListener('resize', changed);
  }
}

export const keyboard = new Keyboard();

/** Scrolls until a field shows above a keyboard and the controls that float over it, with some room below. */
export function clear(field: Element, room = 16, behavior: ScrollBehavior = 'auto') {
  const { top, bottom } = field.getBoundingClientRect();
  const view = window.visualViewport ?? { offsetTop: 0, height: innerHeight };
  const low = view.offsetTop + view.height - (parseFloat(getComputedStyle(field).getPropertyValue('--floor')) || 0) - room;
  if (bottom > low) scrollBy({ top: Math.min(bottom - low, top - 16), behavior });
  else if (top < 16) scrollBy({ top: top - 16, behavior });
}
