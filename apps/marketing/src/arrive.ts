/**
 * Holds something back until it is first seen, then lets its CSS settle it into
 * place. Nothing is held if it is on screen from the start, if scripts don't run
 * or if less motion is asked for.
 */
export function arrive(threshold = 0.3) {
  return (node: Element) => {
    if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return node.classList.add('waiting');
      node.classList.remove('waiting');
      observer.disconnect();
    }, { threshold });
    observer.observe(node);
    return () => observer.disconnect();
  };
}
