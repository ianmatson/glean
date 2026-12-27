<script lang="ts">
  import { library } from '../lib/library.svelte';
  import { isChecked, type Item } from '../lib/types';
  import Face from './Face.svelte';
  import Glyph from './Glyph.svelte';
  import Hear from './Hear.svelte';

  let { item, onopen, n = 0, number = 0 }: { item: Item; onopen: () => void; n?: number; number?: number } = $props();
  const clip = $derived(library.mainClip(item));
  const cue = $derived(library.cueOf(item));
  const name = $derived(cue || item.expression || 'Untitled');
</script>

<article class="rise" style:--n={Math.min(n, 12)}>
  <button class="open" onclick={onopen} aria-label="Open {name}"><Face {item} keep blank="Add words" /></button>
  {#if number}<span class="number nums">{number}</span>{/if}
  {#if item.flagged}<span class="flag"><span class="hidden">Bookmarked</span></span>{/if}
  {#if clip}<span class="hear"><Hear {clip} {name} /></span>{/if}
  <div class="words">
    {#if item.expression}<p class="said" dir="auto">{item.expression}{#if isChecked(item)}<span class="checked" title="Checked with a speaker"><Glyph name="check" size={14} /><span class="hidden">Checked</span></span>{/if}</p>{/if}
    {#if cue && (item.expression || library.pictureOf(item))}<p class={['cue', { first: !item.expression }]} dir="auto">{cue}</p>{/if}
    {#if !clip}<p class="soft small">No recording yet</p>{/if}
  </div>
</article>

<style>
  article { position: relative; }
  /* A picture may still be on its way from another screen. What sits on it waits until it's there. */
  .number, .flag, .hear { animation: land 0.36s 0.36s var(--land) backwards; }
  .open { display: block; width: 100%; aspect-ratio: 1; border-radius: var(--round); transition: scale 0.42s var(--settle); }
  .open:active { scale: 0.98; }
  .open :global(img) { transition: scale 0.7s var(--settle); }
  .hear { position: absolute; right: 10px; top: 0; margin-top: calc(100cqi - 54px); }
  article { container-type: inline-size; }
  .number { position: absolute; left: 10px; top: 10px; display: grid; place-content: center; min-width: 30px; height: 30px; padding-inline: 8px; border-radius: 15px; background: var(--raised); font-size: 0.875rem; font-weight: 600; pointer-events: none; }
  .flag { position: absolute; right: 12px; top: 12px; width: 18px; height: 18px; border-radius: 50%; background: var(--gold); box-shadow: 0 0 0 3px var(--paper); pointer-events: none; }
  .words { display: grid; gap: 1px; padding: 10px 2px 0; line-height: 1.3; }
  .said { font-size: 1.3125rem; line-height: 1.25; }
  /* Some hold a page of writing. All of it is a tap away. */
  .said, .cue { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; line-clamp: 4; overflow: hidden; }
  .checked { display: inline-block; margin-left: 6px; color: var(--teal); vertical-align: -1px; }
  .cue { color: var(--ink-2); font-size: 0.9375rem; overflow-wrap: anywhere; }
  .first { color: var(--ink); font-size: 1.0625rem; font-weight: 550; }
  @media (hover: hover) { .open:hover :global(img) { scale: 1.03; } }
</style>
