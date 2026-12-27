<script lang="ts">
  import { X } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import { router } from '../lib/route.svelte';
  import { refit } from '../lib/steady';
  import Dock from './Dock.svelte';

  /** The room every activity happens in: a quiet bar, a stage and a dock. */
  let { title, back, progress, options, children, dock, above, keys = {} }: {
    title: string; back: string; progress?: Snippet; options?: Snippet; children: Snippet; dock?: Snippet; above?: Snippet;
    /** What single keys do, when nobody is typing. */
    keys?: Record<string, (() => void) | undefined>;
  } = $props();
  refit();

  function press(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
    const at = event.target as HTMLElement;
    if (at.closest('input:not([type="radio"], [type="checkbox"]), textarea, select, dialog, [role="menu"]')) return;
    if ((event.key === ' ' || event.key === 'Enter') && at.closest('button, a, input, summary, label')) return;
    const act = keys[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (!act) return;
    event.preventDefault();
    act();
  }
</script>

<svelte:window onkeydown={press} />

<div class="session">
  <header>
    <button class="round close" aria-label="Close" onclick={() => router.leave(back)}><X /></button>
    <div class="middle">{#if progress}{@render progress()}{:else}<span class="title">{title}</span>{/if}</div>
    <div class="options">{@render options?.()}</div>
  </header>
  <main>
    <h1 class="hidden" tabindex="-1">{title}</h1>
    <div class="still">{@render children()}</div>
  </main>
  {#if dock}<Dock {above}>{@render dock()}</Dock>{/if}
</div>

<style>
  .session { display: flex; flex-direction: column; height: 100dvh; overflow: hidden; }
  header { display: grid; grid-template-columns: minmax(max-content, 1fr) minmax(0, 520px) minmax(max-content, 1fr); align-items: center; gap: 12px; padding: max(10px, env(safe-area-inset-top)) calc(var(--gutter) - 16px) 6px calc(var(--gutter) - 17px); }
  .middle { text-align: center; }
  .title { display: block; font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .options { display: flex; justify-content: flex-end; }
  main { position: relative; flex: 1; min-height: 0; }
  /* The dock follows the bottom of the window as a phone browser's bars come and go. The stage doesn't, so its pictures hold still. */
  .still { display: flex; flex-direction: column; height: calc(100% + var(--short) - 100dvh); padding-inline: var(--gutter); }
  /* If the window gets shorter than the stage, the rest is a scroll away. A focus ring still shows along the bottom. */
  @media (hover: none) { main { margin-bottom: -6px; padding-bottom: 6px; overflow-y: auto; } }
  @media (min-width: 900px) { header { padding-top: max(10px + clamp(0px, var(--short) - 700px, 6px), env(safe-area-inset-top)); } }
</style>
