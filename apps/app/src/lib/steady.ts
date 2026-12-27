/** More than a browser's own bars ever take between them. A window that changes by more really is another size. */
const BARS = 160;

const root = document.documentElement;
let width = 0;
/** What pictures go by, and the shortest the window has been since. */
let held = 0;
let low = 0;
let settling: ReturnType<typeof setTimeout>;

/** How tall the window is, and how tall it is with the browser's bars showing, if the browser says. */
function heights() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position: fixed; width: 100svh; height: 100dvh; visibility: hidden';
  document.body.append(probe);
  const { width: least, height: now } = probe.getBoundingClientRect();
  probe.remove();
  return { now, least: Math.min(now, least) };
}

function hold(height: number) {
  held = low = height;
  root.style.setProperty('--short', `${height}px`);
}

function measure() {
  clearTimeout(settling);
  // A window somebody resizes with a mouse is followed all the way, and an installed app has no bars.
  if (matchMedia('(hover: hover), (display-mode: standalone)').matches) {
    width = 0;
    root.style.removeProperty('--short');
    return;
  }
  // Turned on its side.
  if (root.clientWidth !== width) {
    width = root.clientWidth;
    hold(heights().least);
  }
  settling = setTimeout(() => {
    // A keyboard can take some of the window too, but gives it back.
    if (document.activeElement?.matches('input, textarea, [contenteditable]')) return;
    const { now, least } = heights();
    if (Math.abs(now - held) > BARS) hold(least);
    else low = Math.min(low, least);
  }, 200);
}

/** A screen nobody has seen yet can go by the shortest the window has been. */
export function refit() {
  if (low < held) hold(low);
}

/**
 * Phones slide the browser's bars away and back all the time, and the window's height goes with them. Whatever sizes a
 * picture by height goes by `--short` instead, which holds still until the phone is turned.
 */
export function steady() {
  measure();
  addEventListener('resize', measure);
}
