<script lang="ts">
  import { Play, Square } from '@lucide/svelte';
  import { player } from '../lib/player.svelte';
  import type { Clip } from '../lib/types';

  let { clip, label = 'Play', name = '' }: { clip: Clip; label?: string; name?: string } = $props();
  const playing = $derived(player.current === clip.id);
</script>

<button class={['btn', { icon: !label }]} aria-label={name ? `${playing ? 'Stop' : 'Play'} ${name}` : undefined} onclick={() => player.toggle(clip)}>
  {#if playing}<Square size={19} fill="currentColor" />{:else}<Play size={20} fill="currentColor" />{/if}{#if label}{playing ? 'Stop' : label}{/if}
</button>
