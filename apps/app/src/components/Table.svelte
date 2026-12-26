<script lang="ts">
  import { Check, Flag, X } from '@lucide/svelte';
  import { tick } from 'svelte';
  import { flip } from 'svelte/animate';
  import { cubicOut } from 'svelte/easing';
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

  function deal(_node: Element) {
    return { duration: still ? 0 : 260, easing: cubicOut, css: (t: number, u: number) => `opacity:${t};translate:0 ${u * 24}px` };
  }
</script>

<ul class={['table', { many: items.length > 8, pair: items.length === 2 }]} style:--cols={cols} style:--rows={rows} style:--tall-cols={tallCols} style:--tall-rows={Math.ceil(items.length / tallCols)} style:--around="{around}px" style:--extra="{(captions ? 54 : 0) + (numbered ? 32 : 0) + 14}px">
  {#each items as item, index (item.id)}
    <li animate:flip={{ duration: still ? 0 : 300 }} in:deal>
      <button
        class={['print', marks[item.id] ?? '', { selected: selected === item.id }]}
        aria-pressed={selected === item.id}
        disabled={marks[item.id] === 'wrong'}
        onclick={(event) => {
          onpick(item.id);
          const print = event.currentTarget;
          void tick().then(() => print.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' }));
        }}
      >
        {#if numbered}<span class="number">{index + 1}</span>{/if}
        <span class="photo"><Picture {item} {describe} /></span>
        {#if !describe}<span class="hidden">{index + 1} of {items.length}</span>{/if}
        {#if captions}<span class="caption"><b class="words">{item.expression || '…'}</b>{#if item.cue}<span>{item.cue}</span>{/if}</span>{/if}
        {#if flags && item.flagged}<span class="flag"><Flag size={17} fill="currentColor" /><span class="hidden">Difficult</span></span>{/if}
        {#if marks[item.id]}
          <span class="mark">{#if marks[item.id] === 'right'}<Check size={36} strokeWidth={2.5} /><span class="hidden">Right</span>{:else}<X size={36} strokeWidth={2.5} /><span class="hidden">Not this one</span>{/if}</span>
        {/if}
      </button>
    </li>
  {/each}
</ul>

<style>
  .table {
    display: grid; grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); gap: clamp(10px, 1.6vw, 20px); align-content: start; width: 100%;
    max-width: max(calc(var(--cols) * 150px), calc(var(--cols) * ((100dvh - var(--around)) / var(--rows) - var(--extra))));
  }
  .print { position: relative; display: block; width: 100%; padding: 0; border: 0; background: none; color: var(--ink); text-align: left; -webkit-user-select: none; user-select: none; scroll-margin-block: 24px var(--covered, 24px); }
  .photo { container-type: inline-size; display: block; position: relative; aspect-ratio: 1; overflow: hidden; background: var(--shade); }
  .print:focus-visible { outline-offset: 5px; }
  .print:disabled { opacity: 1; }
  .print:is(.selected, .right) .photo::after { content: ''; position: absolute; inset: 0; border: 7px solid var(--ink); box-shadow: inset 0 0 0 3px var(--paper); }
  .print.right .photo::after { border-color: var(--right); }
  .wrong .photo > :global(*) { opacity: 0.22; }
  .mark { position: absolute; inset: 0; margin: auto; width: 72px; height: 72px; display: grid; place-content: center; border-radius: 50%; }
  .right .mark { background: var(--right); color: #fff; }
  .wrong .mark { background: var(--paper); box-shadow: inset 0 0 0 1.5px var(--ink); }
  .caption { display: grid; padding-top: 8px; line-height: 1.25; font-size: 0.9375rem; }
  .caption b { font-size: 1.25rem; font-weight: 500; letter-spacing: -0.02em; }
  .number { display: block; margin-bottom: 7px; padding-top: 5px; border-top: 1.5px solid var(--ink); font-weight: 700; line-height: 1.2; }
  .flag { position: absolute; top: 10px; right: 10px; display: grid; place-content: center; width: 34px; height: 34px; border-radius: 50%; background: var(--ink); color: var(--paper); }
  @media (min-width: 641px) and (orientation: portrait) {
    .table { --cols: var(--tall-cols) !important; --rows: var(--tall-rows) !important; }
  }
  @media (max-width: 640px) {
    .table { grid-template-columns: repeat(2, minmax(0, 1fr)); max-width: 520px; }
    .table.pair .photo { aspect-ratio: var(--pair, 3 / 4); }
    .table.many { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .table:not(.many) li:only-child { grid-column: 1 / -1; }
  }
  @media (max-width: 640px) and (max-height: 720px) { .table.pair .photo { aspect-ratio: var(--pair-short, 1); } }
</style>
