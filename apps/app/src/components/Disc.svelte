<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  /** The one main control of an activity. Always in the middle of the dock. */
  let { tone = 'gold', label, progress = 0, children, small = false, ...rest }: { tone?: 'gold' | 'ink' | 'red' | 'teal'; label: string; progress?: number; children: Snippet; small?: boolean } & Omit<HTMLButtonAttributes, 'children'> = $props();
</script>

<button class={['disc', tone, { small }]} aria-label={label} {...rest}>
  {#if progress > 0}<svg class="ring" viewBox="0 0 76 76" aria-hidden="true"><circle cx="38" cy="38" r={tone === 'gold' ? 36.3 : 32} pathLength="1" stroke-dasharray="{Math.min(1, progress)} 1" /></svg>{/if}
  <span class="face">{@render children()}</span>
</button>

<style>
  .disc { position: relative; display: grid; place-items: center; flex: none; width: 76px; height: 76px; border-radius: 50%; color: var(--ink); background: var(--gold); transition: background-color 0.2s ease-out, scale 0.14s ease-out, opacity 0.14s ease-out; user-select: none; }
  .small { width: 60px; height: 60px; }
  @media (max-width: 350px) { .disc:not(.small) { width: 66px; height: 66px; } }
  .ink { background: var(--ink); color: var(--paper); }
  .red { background: var(--red); color: #fff; }
  .teal { background: var(--teal); color: #fff; }
  .disc:active:not(:disabled) { scale: 0.95; }
  .disc:disabled { opacity: 0.32; }
  .face { display: grid; place-items: center; }
  .ring { position: absolute; inset: 0; rotate: -90deg; }
  .ring circle { fill: none; stroke: currentColor; stroke-width: 3.4; stroke-linecap: butt; }
  @media (hover: hover) {
    .disc:hover:not(:disabled) { background: #f4bf45; }
    .ink:hover:not(:disabled) { background: var(--ink-hover); }
    .red:hover:not(:disabled) { background: #bd3323; }
    .teal:hover:not(:disabled) { background: #1a6a61; }
  }
</style>
