<script lang="ts">
  import { library } from '../lib/library.svelte';
  import type { Size } from '../lib/media';
  import type { Item } from '../lib/types';
  import Photo from './Photo.svelte';

  /**
   * What stands for an item: its picture, or its words set large when it has
   * none. `quiet` keeps a picture from naming itself to a screen reader, for a
   * quiz. `as` shows the words even when there is a picture.
   */
  let { item, size = 'small', quiet = false, as = 'pictures', keep = false, blank = 'Untitled' }: { item: Item; size?: Size; quiet?: boolean; as?: 'pictures' | 'words'; keep?: boolean; blank?: string } = $props();
  const picture = $derived(library.pictureOf(item));
  const cue = $derived(library.cueOf(item));
  const words = $derived(cue || item.expression);
  const long = $derived(words.length > 64 ? 'longest' : words.length > 26 ? 'long' : words.length > 12 ? 'medium' : '');
</script>

<span class="face" data-keep={keep ? `item-${item.id}` : undefined}>
  {#if picture && as === 'pictures'}<Photo media={picture} alt={quiet ? '' : cue || item.expression} {size} />
  {:else}<span class={['words', long, { said: !cue && !!item.expression, none: !words }]} dir="auto">{words || blank}</span>{/if}
</span>

<style>
  .face { container-type: inline-size; position: relative; display: block; width: 100%; height: 100%; overflow: hidden; border-radius: inherit; background: var(--sunken); }
  .words { display: grid; place-content: center; width: 100%; height: 100%; padding: 8cqi; font-size: clamp(0.875rem, 13.5cqi, 3.5rem); font-weight: 600; line-height: 1.1; letter-spacing: -0.025em; text-align: center; text-wrap: balance; overflow-wrap: anywhere; hyphens: auto; }
  .said { font-weight: 500; letter-spacing: 0; font-size: clamp(0.9375rem, 15cqi, 4rem); }
  .medium { font-size: clamp(0.8125rem, 11.4cqi, 3rem); }
  .long { font-size: clamp(0.75rem, 9.6cqi, 2.25rem); line-height: 1.18; }
  .longest { font-size: clamp(0.6875rem, 7.4cqi, 1.5rem); line-height: 1.22; }
  .none { color: var(--ink-2); font-weight: 500; }
</style>
