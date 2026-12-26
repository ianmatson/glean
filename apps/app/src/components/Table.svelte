<script lang="ts">
  import { Check, Flag, X } from '@lucide/svelte';
  import { tick } from 'svelte';
  import { flip } from 'svelte/animate';
  import { backOut } from 'svelte/easing';
  import { prefersReducedMotion } from 'svelte/motion';
  import type { Item } from '../lib/types';
  import Picture from './Picture.svelte';

  interface Props {
    items: Item[];
    onpick: (id: string) => void;
    selected?: string | null;
    captions?: boolean;
    numbered?: boolean;
    flags?: boolean;
    /** Describe pictures to screen readers. Off when that would give an answer away. */
    describe?: boolean;
    marks?: Record<string, 'right' | 'wrong'>;
    /** Height taken by everything around the table, so the prints fit the screen. */
    around?: number;
  }
  let { items, onpick, selected = null, captions = false, numbered = false, flags = false, describe = true, marks = {}, around = 300 }: Props = $props();

  const cols = $derived(items.length <= 3 ? Math.max(items.length, 1) : items.length === 4 ? 2 : items.length <= 6 ? 3 : items.length <= 8 ? 4 : Math.ceil(Math.sqrt(items.length * 1.5)));
  const rows = $derived(Math.ceil(items.length / cols));
  const tallCols = $derived(items.length === 1 ? 1 : items.length <= 6 ? 2 : items.length <= 12 ? 3 : 4);
  const still = $derived(prefersReducedMotion.current);

  // Each print keeps its own slight tilt wherever it lands.
  const tilt = (id: string) => ([...id].reduce((sum, letter) => sum + letter.charCodeAt(0) * 7, 0) % 5) - 2;

  function deal(_node: Element) {
    return { duration: still ? 0 : 420, easing: backOut, css: (t: number, u: number) => `opacity:${Math.min(1, t * 2)};translate:0 ${u * 90}px;scale:${0.85 + t * 0.15}` };
  }
</script>

<ul class={['table', { many: items.length > 8, pair: items.length === 2 }]} style:--cols={cols} style:--rows={rows} style:--tall-cols={tallCols} style:--tall-rows={Math.ceil(items.length / tallCols)} style:--around="{around}px">
  {#each items as item, index (item.id)}
    <li animate:flip={{ duration: still ? 0 : 380 }} in:deal>
      <button
        class={['print', marks[item.id] ?? '', { selected: selected === item.id }]}
        style:--tilt="{tilt(item.id)}deg"
        aria-pressed={selected === item.id}
        disabled={marks[item.id] === 'wrong'}
        onclick={(event) => {
          onpick(item.id);
          const print = event.currentTarget;
          void tick().then(() => print.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' }));
        }}
      >
        <span class="photo"><Picture {item} {describe} /></span>
        {#if !describe}<span class="hidden">{index + 1} of {items.length}</span>{/if}
        {#if captions}<span class="caption"><b class="words">{item.expression || '…'}</b>{#if item.cue}<span>{item.cue}</span>{/if}</span>{/if}
        {#if numbered}<span class="corner number">{index + 1}</span>{/if}
        {#if flags && item.flagged}<span class="corner flag"><Flag size={18} fill="currentColor" /><span class="hidden">Difficult</span></span>{/if}
        {#if marks[item.id]}
          <span class="mark">{#if marks[item.id] === 'right'}<Check size={34} strokeWidth={3} /><span class="hidden">Right</span>{:else}<X size={34} strokeWidth={3} /><span class="hidden">Not this one</span>{/if}</span>
        {/if}
      </button>
    </li>
  {/each}
</ul>

<style>
  .table {
    display: grid; grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); gap: clamp(12px, 2vw, 26px); width: 100%; margin-inline: auto;
    max-width: max(calc(var(--cols) * 150px), calc(var(--cols) * (100dvh - var(--around)) / var(--rows)));
  }
  .print {
    position: relative; display: block; width: 100%; padding: clamp(6px, 0.8vw, 11px); border: 0; border-radius: 4px; background: #fff; color: var(--ink);
    rotate: var(--tilt); box-shadow: 0 2px 0 rgb(10 44 34 / 0.18), 0 10px 22px -8px rgb(10 44 34 / 0.45); transition: rotate 0.2s, scale 0.2s, opacity 0.2s, box-shadow 0.2s;
    -webkit-user-select: none; user-select: none;
  }
  .photo { container-type: inline-size; display: block; aspect-ratio: 1; overflow: hidden; border-radius: 2px; background: var(--lilac-pale); }
  .print { scroll-margin-block: 24px var(--covered, 24px); }
  .selected { rotate: 0deg; scale: 1.02; box-shadow: 0 0 0 5px var(--leaf), 0 16px 30px -8px rgb(10 44 34 / 0.55); }
  .print:focus-visible { outline: 4px solid var(--focus, var(--leaf)); outline-offset: 4px; }
  .print:disabled { opacity: 1; }
  .right { rotate: 0deg; scale: 1.03; box-shadow: 0 0 0 6px var(--sprout); }
  .wrong .photo { opacity: 0.25; }
  .mark { position: absolute; inset: 0; margin: auto; width: 68px; height: 68px; display: grid; place-content: center; border-radius: 50%; color: var(--leaf-deep); }
  .right .mark { background: var(--sprout); }
  .wrong .mark { background: #fff; }
  .caption { display: grid; padding: 8px 3px 2px; text-align: left; line-height: 1.3; font-size: 0.9375rem; }
  .caption b { font-size: 1.15rem; }
  .corner { position: absolute; top: -8px; display: grid; place-content: center; width: 34px; height: 34px; border-radius: 50%; background: var(--leaf); color: #fff; font-weight: 700; }
  .number { left: -8px; }
  .flag { right: -8px; background: var(--sprout); color: var(--leaf-deep); }
  @media (min-width: 641px) and (orientation: portrait) {
    .table { --cols: var(--tall-cols) !important; --rows: var(--tall-rows) !important; }
  }
  @media (max-width: 640px) {
    .table { grid-template-columns: repeat(2, minmax(0, 1fr)); max-width: 520px; }
    .table.pair .photo { aspect-ratio: 3 / 4; }
    .table.many { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .table:not(.many) li:only-child { grid-column: 1 / -1; }
  }
</style>
