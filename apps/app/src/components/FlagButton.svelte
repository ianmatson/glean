<script lang="ts">
  import { Flag } from '@lucide/svelte';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import type { Item } from '../lib/types';

  let { item, compact = false }: { item: Item; compact?: boolean } = $props();
</script>

<button
  class={['btn plain', { icon: compact }]} aria-pressed={item.flagged} aria-label={compact ? `Difficult: ${item.cue || item.expression || 'untitled'}` : undefined}
  onclick={() => attempt(() => library.updateItem(item.id, (current) => ({ flagged: !current.flagged })))}
>
  <Flag size={20} fill={item.flagged ? 'var(--ink)' : 'none'} />{#if !compact}<span>Difficult</span>{/if}
</button>
