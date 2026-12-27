<script lang="ts" module>
  /** The disc falls into place once. From then on it's simply there. */
  let fallen = false;
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { clear, keyboard } from '../lib/keyboard.svelte';
  import Mark from './Mark.svelte';
  import Wordmark from './Wordmark.svelte';

  /** The way in. One thing to read and one thing to do, on every step until there's a library to show. */
  let { children, foot }: { children: Snippet; foot: Snippet } = $props();
  const drop = !fallen;
  fallen = true;

  /** A phone's keyboard mustn't hide the button that goes with the field, or what's said under it. */
  const show = () => {
    const form = document.activeElement?.closest('form');
    if (form && keyboard.height) clear(form);
  };
  let words = $state<HTMLElement>();
  $effect(() => {
    const said = new ResizeObserver(show);
    said.observe(words!);
    const still = keyboard.moved(show);
    return () => {
      said.disconnect();
      still();
    };
  });
</script>

<main class="wrap">
  <header><Wordmark width={104} /></header>
  <div class="art" aria-hidden="true"><Mark size="100%" {drop} /></div>
  <div class="words" bind:this={words} onfocusin={show}>{@render children()}</div>
  <footer class="small soft">{@render foot()}</footer>
</main>

<style>
  main { flex: 1; display: grid; grid-template: auto 1fr auto / minmax(0, 7fr) minmax(0, 5fr); column-gap: clamp(32px, 6vw, 96px); padding-block: calc(26px + env(safe-area-inset-top)) calc(24px + env(safe-area-inset-bottom) + var(--keyboard, 0px)); }
  header { grid-column: 1 / -1; }
  .words { grid-area: 2 / 1; display: grid; gap: 22px; align-content: center; max-width: 620px; padding-block: 32px; }
  .words :global {
    h1 { font-size: clamp(2.375rem, 1.2rem + 4.1vw, 4.375rem); line-height: 0.99; letter-spacing: -0.042em; }
    .lead { max-width: 40ch; font-size: clamp(1.0625rem, 1rem + 0.4vw, 1.25rem); line-height: 1.45; color: var(--ink-2); }
    .lead b { color: var(--ink); font-weight: 550; overflow-wrap: anywhere; }
    form { display: grid; gap: 10px; margin-top: 10px; }
    form label { font-weight: 550; }
    /* One field from step to step: it moves to where the next one is. */
    .entry { position: relative; view-transition-name: entry; }
    .entry input { min-height: 64px; padding: 8px 160px 8px 26px; border-radius: 32px; font-size: 1.125rem; }
    .entry .btn { position: absolute; right: 8px; top: 8px; }
  }
  /* The same on every step, so it holds still while the rest changes. */
  .art { view-transition-name: art; grid-area: 2 / 2; align-self: center; justify-self: end; width: min(100%, 460px); }
  footer { view-transition-name: foot; grid-column: 1 / -1; align-self: end; display: flex; flex-wrap: wrap; align-items: center; gap: 0 24px; justify-content: space-between; min-height: 44px; }
  footer :global(:is(a, button)) { margin-inline: -8px; padding: 10px 8px; }
  @media (max-width: 820px) {
    main { grid-template: auto auto 1fr auto / minmax(0, 1fr); }
    .art { display: none; }
    .words { grid-area: auto; align-content: start; padding-block: clamp(36px, var(--short) * 0.09, 120px) 28px; }
  }
  @media (max-width: 480px) {
    .words { gap: 16px; }
    .words :global {
      .entry input { padding-inline: clamp(16px, 7vw, 26px); }
      .entry .btn { position: static; width: 100%; min-height: 56px; margin-top: 10px; border-radius: 28px; }
    }
  }
</style>
