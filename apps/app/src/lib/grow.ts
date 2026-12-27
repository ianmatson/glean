/** How tall a hint is. Safari doesn't count all of it, so it's measured as if someone had written it. */
function hinted(box: HTMLTextAreaElement) {
  const copy = box.cloneNode() as HTMLTextAreaElement;
  copy.value = box.placeholder;
  box.after(copy);
  const height = copy.scrollHeight;
  copy.remove();
  return height;
}

/** Makes a text box as tall as what's in it, or as the hint standing in for that, wherever the browser doesn't. */
export const grow = (_text: string) => (box: HTMLTextAreaElement) => {
  const able = CSS.supports('field-sizing', 'content');
  let width = 0;
  function fit() {
    box.style.height = able ? '' : 'auto';
    if (!(able && box.value) && box.scrollHeight > box.clientHeight + 1) box.style.height = `${box.value ? box.scrollHeight : hinted(box)}px`;
    width = box.clientWidth;
  }
  fit();
  // What it's in may not be showing yet, and a tablet can be turned.
  const watch = new ResizeObserver(() => box.clientWidth !== width && requestAnimationFrame(fit));
  watch.observe(box);
  return () => watch.disconnect();
};
