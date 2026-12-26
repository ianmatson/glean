<script lang="ts">
  import { mediaUrl } from '../lib/media';
  import type { Item } from '../lib/types';

  let { item, describe = true, whole = false }: { item: Item; describe?: boolean; whole?: boolean } = $props();
  let src = $state('');
  let failed = $state(false);

  $effect(() => {
    const ref = item.image;
    let live = true;
    failed = false;
    if (!ref) src = '';
    else if (ref.kind === 'asset') src = ref.path;
    else mediaUrl(ref).then((url) => live && (src = url), () => live && (failed = true));
    return () => (live = false);
  });
</script>

{#if item.image && !failed}
  {#if src}<img {src} class={{ whole }} alt={describe ? item.cue || 'Picture without a reminder' : 'Picture'} draggable="false" onerror={() => (failed = true)} />{/if}
{:else}
  <span class="text words">{item.cue || item.expression || 'Untitled'}</span>
{/if}

<style>
  img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 30%; user-select: none; -webkit-touch-callout: none; }
  .whole { object-fit: contain; object-position: 0 0; }
  .text { display: grid; place-content: center; width: 100%; height: 100%; padding: 8%; font-size: clamp(1rem, 12cqi, 2.4rem); line-height: 1.3; text-align: center; font-weight: 500; letter-spacing: -0.02em; background: var(--shade); color: var(--ink); overflow: hidden; }
</style>
