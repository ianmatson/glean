<script lang="ts">
  import { flip } from 'svelte/animate';
  import { on } from 'svelte/events';
  import { prefersReducedMotion } from 'svelte/motion';
  import { cubicOut } from 'svelte/easing';
  import { library } from '../lib/library.svelte';
  import type { Item } from '../lib/types';
  import Face from './Face.svelte';

  /**
   * Drag pictures into order, or move the focused one with the arrow keys. A finger
   * has to rest on one to pick it up, so that a swipe still scrolls a long lesson.
   */
  let { items = $bindable() }: { items: Item[] } = $props();
  let grid = $state<HTMLElement>();
  let held = $state<string | null>(null);
  let lean = $state({ x: 0, y: 0 });
  /** Where on the picture it was taken hold of, and where the pointer is now. */
  let grip = { x: 0, y: 0 };
  let point = { x: 0, y: 0 };
  let resting: ReturnType<typeof setTimeout> | undefined;
  let said = $state('');

  const name = (item: Item) => library.cueOf(item) || item.expression || 'Untitled';
  function move(id: string, to: number) {
    const from = items.findIndex((item) => item.id === id);
    if (to === from || to < 0 || to >= items.length) return;
    items = items.toSpliced(from, 1).toSpliced(to, 0, items[from]!);
  }

  function cell() {
    const style = getComputedStyle(grid!);
    const columns = style.gridTemplateColumns.split(' ').length;
    const box = grid!.getBoundingClientRect();
    const first = (grid!.firstElementChild as HTMLElement).getBoundingClientRect();
    return { box, columns, across: (box.width + parseFloat(style.columnGap)) / columns, down: first.height + parseFloat(style.rowGap) };
  }

  function press(event: PointerEvent & { currentTarget: HTMLElement }, item: Item) {
    if (event.button || held) return;
    const at = event.currentTarget.getBoundingClientRect();
    point = { x: event.clientX, y: event.clientY };
    grip = { x: point.x - at.left, y: point.y - at.top };
    const take = () => {
      held = item.id;
      lean = { x: 0, y: 0 };
    };
    clearTimeout(resting);
    if (event.pointerType === 'mouse') take();
    else resting = setTimeout(take, 200);
  }

  function drag(event: PointerEvent) {
    if (held) {
      point = { x: event.clientX, y: event.clientY };
      place();
    } else if (Math.hypot(event.clientX - point.x, event.clientY - point.y) > 10) clearTimeout(resting);
  }

  function place() {
    if (!held || !grid) return;
    const { box, columns, across, down } = cell();
    const [x, y] = [point.x - box.left - grip.x, point.y - box.top - grip.y];
    const column = Math.max(0, Math.min(columns - 1, Math.round(x / across)));
    move(held, Math.min(items.length - 1, Math.max(0, Math.round(y / down)) * columns + column));
    const now = items.findIndex((item) => item.id === held);
    lean = { x: x - (now % columns) * across, y: y - Math.floor(now / columns) * down };
  }

  function release() {
    clearTimeout(resting);
    held = null;
  }

  // Once something is held, moving the finger moves that and not the page.
  const steady = (node: HTMLElement) => on(node, 'touchmove', (event) => held && event.cancelable && event.preventDefault(), { passive: false });

  // Near the top or the bottom, the page comes along for as long as it's held there.
  const EDGE = 96;
  $effect(() => {
    if (!held) return;
    let before = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const over = Math.max(0, point.y - innerHeight + EDGE) - Math.max(0, EDGE - point.y);
      if (over) {
        scrollBy({ top: (Math.max(-EDGE, Math.min(EDGE, over)) / EDGE) * 0.9 * (now - before), behavior: 'instant' });
        place();
      }
      before = now;
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  });

  function key(event: KeyboardEvent, item: Item, index: number) {
    const { columns } = cell();
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
    if (!by) return;
    event.preventDefault();
    const target = event.currentTarget as HTMLElement;
    move(item.id, Math.max(0, Math.min(items.length - 1, index + by)));
    said = `${name(item)}, ${items.findIndex((other) => other.id === item.id) + 1} of ${items.length}`;
    requestAnimationFrame(() => target.focus());
  }
</script>

<!-- Listening here, a quick movement can't leave the picture behind. -->
<svelte:window onpointermove={drag} onpointerup={release} onpointercancel={release} />
<p class="soft fine">Drag into the order you want, or use the arrow keys.</p>
<p class="soft coarse">Hold one for a moment, then drag it where you want it.</p>
<ol bind:this={grid} {@attach steady}>
  {#each items as item, index (item.id)}
    <li animate:flip={{ duration: held === item.id || prefersReducedMotion.current ? 0 : 320, easing: cubicOut }}>
      <button
        class={{ held: held === item.id }} style:translate={held === item.id ? `${lean.x}px ${lean.y}px` : undefined}
        aria-label="{name(item)}, {index + 1} of {items.length}" onpointerdown={(event) => press(event, item)} oncontextmenu={(event) => held && event.preventDefault()}
        onkeydown={(event) => key(event, item, index)}
      ><Face {item} /></button>
      <span class="name">{name(item)}</span>
    </li>
  {/each}
</ol>
<span class="hidden" aria-live="polite">{said}</span>

<style>
  ol { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(132px, 28vw), 1fr)); gap: 16px; margin-top: 18px; }
  li { display: grid; gap: 6px; }
  button { position: relative; z-index: 0; display: block; width: 100%; aspect-ratio: 1; border-radius: var(--round); cursor: grab; user-select: none; -webkit-touch-callout: none; transition: translate 0.36s var(--settle), scale 0.36s var(--settle), box-shadow 0.36s ease-out, z-index 0s 0.36s; }
  button :global(img) { pointer-events: none; }
  .held { z-index: 3; scale: 1.06; cursor: grabbing; transition: scale 0.28s var(--settle), box-shadow 0.2s; box-shadow: 0 24px 48px -16px rgb(28 26 24 / 0.5); }
  .coarse { display: none; }
  @media (pointer: coarse) { .fine { display: none; } .coarse { display: block; } }
  .name { overflow: hidden; font-size: 0.875rem; text-align: center; text-overflow: ellipsis; white-space: nowrap; color: var(--ink-2); }
</style>
