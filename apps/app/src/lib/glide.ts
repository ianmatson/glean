import { tick } from 'svelte';
import { prefersReducedMotion } from 'svelte/motion';

/** Makes a change to what's in `box`, and lets everything below it ease into place rather than jump. */
export async function glide(box: HTMLElement | undefined, change: () => void) {
  const look = (node: HTMLElement) => ({ height: `${node.offsetHeight}px`, marginTop: getComputedStyle(node).marginTop, overflow: 'clip' });
  const before = box && look(box);
  change();
  await tick();
  if (!box || !before || prefersReducedMotion.current) return;
  const after = look(box);
  if (after.height !== before.height) box.animate([before, after], { duration: 400, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
}
