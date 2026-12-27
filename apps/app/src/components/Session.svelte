<script lang="ts">
  import { X } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import { router } from '../lib/route.svelte';
  import Dock from './Dock.svelte';

  /** The room every activity happens in: a quiet bar, a stage and a dock. */
  let { title, back, progress, options, children, dock, above, keys = {} }: {
    title: string; back: string; progress?: Snippet; options?: Snippet; children: Snippet; dock?: Snippet; above?: Snippet;
    /** What single keys do, when nobody is typing. */
    keys?: Record<string, (() => void) | undefined>;
  } = $props();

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
    {@render children()}
  </main>
  {#if dock}<Dock {above}>{@render dock()}</Dock>{/if}
</div>

<style>
  .session { display: flex; flex-direction: column; height: 100dvh; overflow: hidden; }
  header { display: grid; grid-template-columns: minmax(max-content, 1fr) minmax(0, 520px) minmax(max-content, 1fr); align-items: center; gap: 12px; padding: max(10px, env(safe-area-inset-top)) calc(var(--gutter) - 16px) 6px calc(var(--gutter) - 17px); }
  .middle { text-align: center; }
  .title { display: block; font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .options { display: flex; justify-content: flex-end; }
  main { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; padding-inline: var(--gutter); }
  @media (min-width: 900px) and (min-height: 700px) { header { padding-top: max(16px, env(safe-area-inset-top)); } }
</style>
