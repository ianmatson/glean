<script lang="ts">
  import { ImageOff } from '@lucide/svelte';
  import { useMedia, type Size } from '../lib/media';
  import { once } from '../lib/once';
  import type { MediaRef } from '../lib/types';

  let { media, alt, size = 'small' }: { media: MediaRef; alt: string; size?: Size } = $props();
  let url = $state('');
  let failed = $state(false);

  $effect(() => {
    const file = useMedia(media, size);
    let live = true;
    failed = false;
    file.url.then((ready) => live && (url = ready), () => live && (failed = true));
    return () => {
      live = false;
      file.release();
    };
  });
</script>

{#if failed}<span class="lost"><ImageOff size={22} /><span class="hidden">{alt ? `${alt}. ` : ''}This picture is missing.</span></span>
{:else if url}<img {@attach once} src={url} {alt} draggable="false" onerror={() => (failed = true)} />
{:else if alt}<span class="hidden" role="img" aria-label={alt}></span>{/if}

<style>
  img { width: 100%; height: 100%; object-fit: cover; user-select: none; -webkit-touch-callout: none; animation: appear 0.22s ease-out; }
  .lost { display: grid; place-content: center; width: 100%; height: 100%; color: var(--ink-2); }
</style>
