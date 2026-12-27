<script lang="ts">
  import { player } from '../lib/player.svelte';
  import type { Clip } from '../lib/types';
  import Glyph from './Glyph.svelte';

  /** A small round button that plays one sound, and turns gold while it does. */
  let { clip, name = '', size = 44, on = 'raised' }: { clip: Clip | undefined; name?: string; size?: number; on?: 'raised' | 'paper' | 'sunken' } = $props();
  const playing = $derived(player.isOn(clip?.id));
  const done = $derived(playing && player.length ? Math.min(1, player.time / player.length) : 0);
</script>

<button class={['hear', on, { playing }]} style:--size="{size}px" disabled={!clip} aria-label={`${playing ? 'Stop' : 'Play'} ${name}`.trim()} onclick={(event) => { event.stopPropagation(); if (clip) player.tap(clip); }}>
  {#if playing}<svg class="ring" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="20.2" pathLength="1" stroke-dasharray="{done} 1" /></svg>{/if}
  <Glyph name={playing ? 'stop' : 'play'} size={size * 0.46} />
</button>

<style>
  .hear { position: relative; display: inline-grid; place-items: center; flex: none; width: var(--size); height: var(--size); border-radius: 50%; background: var(--raised); color: var(--ink); transition: background-color 0.14s ease-out, scale 0.14s ease-out; }
  .paper { background: var(--paper); }
  .sunken { background: var(--sunken); }
  .hear:active { scale: 0.94; }
  .playing { background: var(--gold); }
  .hear:disabled { opacity: 0; }
  .ring { position: absolute; inset: 0; rotate: -90deg; }
  .ring circle { fill: none; stroke: var(--ink); stroke-width: 2.6; }
  @media (hover: hover) { .hear:hover:not(:disabled) { background: var(--gold); } }
</style>
