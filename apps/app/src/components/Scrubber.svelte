<script lang="ts">
  import { clock } from '../lib/files';
  import { player } from '../lib/player.svelte';
  import type { Clip } from '../lib/types';

  /** Moves through a recording, even before it has been played. `marks` are moments worth finding again, in seconds. */
  let { clip, at = 0, marks = [] }: { clip: Clip | undefined; at?: number; marks?: number[] } = $props();
  const mine = $derived(!!clip && player.current === clip.id && !player.resting);
  const time = $derived(mine ? player.time : at);
  const length = $derived((mine && player.length) || clip?.seconds || 0);
  const share = $derived(length ? Math.min(1, time / length) : 0);

  async function seek(to: number) {
    if (!clip) return;
    if (!mine) await player.open(clip, to);
    player.seek(to);
  }
</script>

<div class={['scrubber', { disabled: !clip }]}>
  <span class="nums time">{clock(time)}</span>
  <span class="bar">
    <span class="track"><span class="fill" style:width="{share * 100}%"></span></span>
    {#each marks as moment, i (i)}{#if moment <= length}<span class="mark" style:left="{(moment / length) * 100}%"></span>{/if}{/each}
    <span class="knob" style:left="{share * 100}%"></span>
    <input type="range" min="0" max={length || 1} step="0.05" value={time} aria-label="Position" aria-valuetext="{clock(time)} of {clock(length)}" disabled={!clip} oninput={(event) => seek(event.currentTarget.valueAsNumber)} />
  </span>
  <span class="nums time end">{length ? clock(length) : ''}</span>
</div>

<style>
  .scrubber { flex: 1; display: flex; align-items: center; gap: 10px; font-size: 0.875rem; font-weight: 500; color: var(--ink-2); transition: opacity 0.14s; }
  .disabled { opacity: 0.4; }
  .time { min-width: 2.4em; }
  .end { text-align: right; }
  .bar { position: relative; flex: 1; height: 32px; }
  .track { position: absolute; inset: 14px 0; border-radius: 2px; background: rgb(28 26 24 / 0.15); overflow: hidden; }
  .fill { display: block; height: 100%; background: var(--ink); }
  .knob { position: absolute; top: 8px; width: 16px; height: 16px; margin-left: -8px; border-radius: 50%; background: var(--ink); transition: scale 0.2s var(--settle); }
  .mark { position: absolute; top: 9px; width: 4px; height: 14px; margin-left: -2px; border-radius: 2px; background: var(--gold); box-shadow: 0 0 0 1.5px var(--raised); }
  input { position: absolute; inset: -6px -8px; width: calc(100% + 16px); height: 44px; margin: 0; opacity: 0; cursor: pointer; touch-action: none; }
  .bar:has(input:active) .knob { scale: 1.35; }
  .bar:has(input:focus-visible) .knob { outline: 3px solid var(--ink); outline-offset: 3px; }
  @media (forced-colors: active) { .bar { forced-color-adjust: none; } .track { background: GrayText; } .fill, .knob { background: CanvasText; } .mark { background: Highlight; box-shadow: none; } }
</style>
