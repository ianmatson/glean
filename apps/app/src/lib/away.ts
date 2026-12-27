import { prefersReducedMotion } from 'svelte/motion';

/** Fades out underneath whatever takes its place, so a change never blinks. */
export const away = (_: Element, { duration = 150 } = {}) => ({ duration: prefersReducedMotion.current ? 0 : duration, css: (t: number) => `opacity: ${t}` });
