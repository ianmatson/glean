<script lang="ts">
  import { library } from '../lib/library.svelte';
  import { photoKey } from '../lib/media';
  import type { Lesson } from '../lib/types';
  import Photo from './Photo.svelte';
  import Poster from './Poster.svelte';

  /** A lesson at a glance: its first pictures, or a poster until it has some. */
  let { lesson }: { lesson: Lesson } = $props();
  const pictures = $derived(
    [
      ...(lesson.photos ?? []).map((media) => ({ media, keep: photoKey(media) })),
      ...library.itemsOf(lesson.id).flatMap(({ id, image }) => (image ? [{ media: image, keep: `item-${id}` }] : [])),
    ].slice(0, 3),
  );
</script>

<span class={['cover', { three: pictures.length > 2 }]}>
  {#each pictures.length > 2 ? pictures : pictures.slice(0, 1) as { media, keep }, i (i)}<span data-keep={keep}><Photo {media} alt="" size={i ? 'small' : 'whole'} /></span>{:else}<Poster of={lesson.idea ?? lesson.id} />{/each}
</span>

<style>
  .cover { display: grid; gap: 3px; width: 100%; height: 100%; overflow: hidden; border-radius: inherit; background: var(--paper); }
  .three { grid-template: 1fr 1fr / 2.06fr 1fr; }
  .three > :first-child { grid-row: span 2; }
  .cover > span { overflow: hidden; background: var(--sunken); }
</style>
