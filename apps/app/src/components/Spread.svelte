<script lang="ts">
  import type { Snippet } from 'svelte';
  import { away } from '../lib/away';
  import type { Item } from '../lib/types';
  import Face from './Face.svelte';

  /** One item at a time, as large as the screen allows, with room beside it for its words. */
  let { item, from = 1, children }: { item: Item; from?: number; children: Snippet } = $props();
</script>

<div class="spread">
  <div class="picture">{#key item.id}<div class="in" out:away style:--from="{from * 28}px"><Face {item} size="whole" keep blank="No words yet" /></div>{/key}</div>
  <div class="words">{@render children()}</div>
</div>

<style>
  .spread { flex: 1; min-height: 0; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr) minmax(0, 1fr); align-items: center; gap: clamp(28px, 5vw, 72px); width: min(100%, 1120px); margin-inline: auto; }
  .picture { display: grid; justify-self: end; width: min(100%, 100cqb, 540px); max-height: 100%; aspect-ratio: 1; }
  .in { grid-area: 1 / 1; min-height: 0; border-radius: 24px; animation: in 0.42s var(--settle) backwards; }
  @keyframes in { from { opacity: 0; transform: translateX(var(--from)); } }
  .words { display: flex; flex-direction: column; justify-content: safe center; gap: 16px; max-height: 100%; padding: 6px 6px 6px 0; overflow-y: auto; }
  @media (max-width: 760px) and (orientation: portrait) {
    .spread { display: flex; flex-direction: column; align-items: stretch; gap: 18px; overflow-y: auto; margin-inline: -6px; padding-inline: 6px; width: auto; }
    .picture { flex: 0 1 min(50dvh, 100vw); min-height: 30dvh; width: 100%; max-width: none; justify-self: stretch; aspect-ratio: auto; max-height: none; }
    .in { border-radius: 20px; }
    .words { flex: 1 0 auto; justify-content: flex-start; max-height: none; padding: 0 0 8px; overflow: visible; }
  }
</style>
