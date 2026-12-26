<script lang="ts">
  import { ticks, type Word } from './dial';
  import { player } from './player.svelte';

  let { word, place, small = false }: { word: Word; place: string; small?: boolean } = $props();
  const name = $derived(`${place}-${word.id}`);
  const playing = $derived(player.current === name);
  const marks = $derived(ticks(word, small ? 72 : 120));
</script>

<button class={{ small }} aria-label="{playing ? 'Stop' : 'Play'} {word.word}" onclick={() => player.toggle(name, word)}>
  <svg viewBox="0 0 100 100" aria-hidden="true">
    <path class="marks" d={marks} />
    <circle class="disc" cx="50" cy="50" r="26" />
    {#if playing}<g class="hand" transform="rotate({player.progress * 360} 50 50)"><path d="M50 50V1.5" /></g>{/if}
    <circle class="hub" cx="50" cy="50" r="10" />
    {#if playing}<path d="M46.2 46.2h7.6v7.6h-7.6z" />{:else}<path d="M47 44.9v10.2l8.4-5.1z" />{/if}
  </svg>
</button>

<style>
  button { display: block; width: 100%; aspect-ratio: 1; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--ink); cursor: pointer; touch-action: manipulation; }
  svg { display: block; width: 100%; height: 100%; }
  .marks { stroke: var(--ink); stroke-width: 0.7; }
  .small .marks { stroke-width: 1.15; }
  .disc { transition: fill 0.12s; }
  .hub { fill: var(--play); }
  .hand path { stroke: var(--play); stroke-width: 1.4; }
  path, circle { fill: var(--ink); }
  @media (hover: hover) { button:hover .disc { fill: var(--ink-lift); } }
  /* The square already says it's playing. */
  @media (prefers-reduced-motion: reduce) { .hand { display: none; } }
</style>
