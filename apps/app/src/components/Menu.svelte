<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  let { trigger, children, class: name = 'round', align = 'end', ...rest }: { trigger: Snippet; children: Snippet<[() => void]>; class?: string; align?: 'start' | 'end' } & Omit<HTMLButtonAttributes, 'children' | 'class'> = $props();
  const id = $props.id();
  let button = $state<HTMLButtonElement>();
  let panel = $state<HTMLElement>();
  let open = $state(false);
  // Older tablets have no popovers, and some that do don't close one when the page beside it is touched.
  const able = 'popover' in HTMLElement.prototype;

  const close = () => (able ? panel?.hidePopover() : (open = false));
  function beside(event: PointerEvent) {
    if (open && !button?.contains(event.target as Node) && !panel?.contains(event.target as Node)) close();
  }

  function place() {
    if (!button || !panel) return;
    const at = button.getBoundingClientRect();
    const [width, height] = [panel.offsetWidth, panel.offsetHeight];
    const left = align === 'end' ? at.right - width : at.left;
    const below = at.bottom + 8 + height <= innerHeight - 12 || at.top < height + 20;
    panel.style.left = `${Math.max(12, Math.min(left, innerWidth - width - 12))}px`;
    panel.style.top = `${Math.max(12, below ? Math.min(at.bottom + 8, innerHeight - height - 12) : at.top - 8 - height)}px`;
    panel.style.transformOrigin = `${align === 'end' ? 'right' : 'left'} ${below ? 'top' : 'bottom'}`;
  }

  /** Starts at the choice that's on, or else at the first one. */
  const enter = () => (panel?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]') ?? panel?.querySelector<HTMLElement>('button:not(:disabled), a[href], input'))?.focus();
  function toggled(event: ToggleEvent) {
    open = event.newState === 'open';
    if (open) enter();
  }
  $effect(() => {
    if (able || !open) return;
    place();
    enter();
  });

  function move(event: KeyboardEvent) {
    if (!able && event.key === 'Escape') {
      event.preventDefault();
      close();
      button?.focus();
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const all = [...(panel?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]') ?? [])];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : (at + (event.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length;
    all[to]?.focus();
    event.preventDefault();
  }
</script>

<svelte:window onresize={() => open && place()} />
<svelte:document onpointerdown={beside} />
<button bind:this={button} class={name} popovertarget={able ? id : undefined} onclick={able ? undefined : () => (open = !open)} aria-haspopup="menu" aria-expanded={open} {...rest}>{@render trigger()}</button>
<div bind:this={panel} {id} popover={able ? 'auto' : undefined} class={['menu', { plain: !able, open: !able && open }]} role="menu" tabindex="-1" onbeforetoggle={(event) => event.newState === 'open' && requestAnimationFrame(place)} ontoggle={toggled} onkeydown={move}>
  {@render children(close)}
</div>

<style>
  .menu {
    position: fixed; inset: auto; margin: 0; width: max-content; min-width: 220px; max-width: min(340px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); padding: 8px; border: 0; border-radius: 22px; overflow-y: auto;
    background: var(--raised); color: var(--ink); font: 400 1.0625rem/1.5 var(--ui); letter-spacing: 0; box-shadow: 0 1px 2px rgb(28 26 24 / 0.08), 0 24px 56px -18px rgb(28 26 24 / 0.42);
    opacity: 0; transform: scale(0.94); transition: opacity 0.14s ease-out, transform 0.28s var(--settle), overlay 0.14s allow-discrete, display 0.14s allow-discrete;
  }
  .menu:popover-open { opacity: 1; transform: none; }
  .plain { z-index: 30; }
  .plain:not(.open) { display: none; }
  .open { opacity: 1; transform: none; }
  @starting-style { .menu:popover-open { opacity: 0; transform: scale(0.94); } }
  .menu :global(:is(button, a, label)) { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 46px; padding: 8px 14px; border-radius: 14px; font-weight: 500; line-height: 1.25; text-align: left; text-decoration: none; cursor: pointer; }
  .menu :global(:is(button, a, label) > svg) { width: 20px; height: 20px; flex: none; color: var(--ink-2); }
  .menu :global(:is(button, a, label) small) { display: block; font-size: 0.875rem; font-weight: 400; color: var(--ink-2); }
  .menu :global(:is(button, a):focus-visible) { outline-offset: -3px; }
  /* The one that's on. */
  .menu :global([aria-checked] > :first-child) { flex: 1; }
  .menu :global([aria-checked='true'])::after { content: ''; flex: none; width: 7px; height: 13px; margin: 0 5px 4px 0; border: solid var(--ink); border-width: 0 1.9px 1.9px 0; rotate: 42deg; }
  .menu :global(hr) { height: 1px; margin: 8px 14px; border: 0; background: var(--line); }
  @media (hover: hover) { .menu :global(:is(button, a, label):hover) { background: var(--paper); } }
</style>
