<script lang="ts">
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import type { Item } from '../lib/types';

  let { item, text = false, filled = false }: { item: Item; text?: boolean; filled?: boolean } = $props();
  const flip = () => attempt(() => library.updateItem(item.id, ({ flagged }) => ({ flagged: !flagged })));
</script>

<button class={[text ? 'btn' : 'round', { filled: filled && !text, on: item.flagged }]} aria-pressed={item.flagged} aria-label={text ? undefined : 'Bookmark'} title={text ? undefined : 'Bookmark'} onclick={flip}>
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 4.2h11a1.3 1.3 0 0 1 1.3 1.3v14.1a.9.9 0 0 1-1.42.73L12 16.4l-5.38 3.93a.9.9 0 0 1-1.42-.73V5.5a1.3 1.3 0 0 1 1.3-1.3Z" /></svg>
  {#if text}<span>{item.flagged ? 'Bookmarked' : 'Bookmark'}</span>{/if}
</button>

<style>
  svg { width: 22px; height: 22px; }
  path { fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linejoin: round; transition: fill 0.14s ease-out, stroke 0.14s ease-out; }
  .on path { fill: var(--gold); stroke: var(--ink); }
  .on svg { animation: land 0.52s var(--land); }
  @media (forced-colors: active) { .on path { fill: currentColor; stroke: currentColor; } }
</style>
