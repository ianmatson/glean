/** Lets an element's entrance play once. Moving it within the page would otherwise start it over. */
export function once(node: HTMLElement) {
  const played = (event: AnimationEvent) => {
    if (event.target !== node) return;
    node.style.animation = 'none';
    node.removeEventListener('animationend', played);
  };
  node.addEventListener('animationend', played);
  return () => node.removeEventListener('animationend', played);
}
