<script module lang="ts">
  /** As Settings gives any amount of space, so two of them can be compared. */
  export const size = (bytes: number) => (bytes < 1e6 ? 'under 1 MB' : bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1)} GB`);
</script>

<script lang="ts">
  import { CloudExclamationPoint } from '@lucide/svelte';
  import { standing } from '../lib/standing';
  import { storageCopy } from '../lib/storage-copy';
  import { sync } from '../lib/sync.svelte';

  /** How much of the account's space is taken. This is what the server last said, so it may be from a while ago. */
  const now = $derived(standing());
  const usage = $derived(sync.usage);
  const old = $derived(now !== 'synced' && now !== 'syncing' && now !== 'pending' && now !== 'full');
  /** Once there's no room at all, the lines above say so, and what to do. */
  const warning = $derived(now === 'full' ? null : usage?.warning);
  const part = $derived(usage?.limitBytes ? Math.min(1, usage.usedBytes / usage.limitBytes) : 0);
  const amount = $derived(usage ? `${size(usage.usedBytes)} of ${size(usage.limitBytes)}` : '');
</script>

{#if usage}
  <div class={['storage', { heed: warning || now === 'full' }]} data-warning={warning}>
    <p class="name"><b>{storageCopy.label}</b><span class="amount nums">{amount[0]!.toUpperCase()}{amount.slice(1)}</span></p>
    <div class="track" role="meter" aria-label={storageCopy.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(part * 100)} aria-valuetext={amount}><span style:scale="{part} 1"></span></div>
    {#if old}<p class="soft small">{storageCopy.lastKnown}</p>{/if}
    <p class="warning" role="status" aria-label={storageCopy.label}>{#if warning}<CloudExclamationPoint size={20} /><span>{storageCopy[warning]}</span>{/if}</p>
  </div>
{/if}

<style>
  .storage { display: grid; gap: 8px; padding-top: 16px; border-top: 1px solid var(--line); line-height: 1.4; }
  .name { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0 16px; }
  .amount { color: var(--ink-2); }
  .track { height: 5px; border-radius: 3px; background: rgb(28 26 24 / 0.14); overflow: hidden; }
  .track span { display: block; height: 100%; background: var(--ink-2); transform-origin: left; transition: scale 0.42s var(--settle); }
  /* Darker, not redder: red is the microphone. */
  .heed .amount { color: var(--ink); font-weight: 550; }
  .heed .track span { background: var(--ink); }
  .warning { display: flex; gap: 10px; padding-top: 2px; font-weight: 500; }
  .warning:empty { display: none; }
  .warning > :global(svg) { margin-top: calc((1lh - 20px) / 2); }
  @media (forced-colors: active) { .track { forced-color-adjust: none; background: GrayText; } .track span, .heed .track span { background: Highlight; } }
</style>
