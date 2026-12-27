<script lang="ts">
  import { ArrowRight } from '@lucide/svelte';
  import { libraryPool } from '../lib/pool';
  import { plan } from '../lib/practice';
  import { libraryPath } from '../lib/route.svelte';
  import { clock, nextUp } from '../lib/soon.svelte';
  import type { Language } from '../lib/types';

  /** Today's words, from every lesson in a language, a tap away. */
  let { language }: { language: Language } = $props();
  const items = $derived(libraryPool(language, new URLSearchParams()).items);
  const now = $derived(clock.now);
  const today = $derived(plan(items, now));
  const begun = $derived(items.some((item) => item.recall?.some(({ at }) => new Date(at).toDateString() === new Date(now).toDateString())));
</script>

{#if today.queue.length}
  <a class="recall" href={libraryPath({}, 'practice')}>
    <h2>Recall</h2>
    <p class="nums">
      {#if today.due}<span><b>{today.due.toLocaleString()}</b> due</span>{/if}
      {#if today.due && today.fresh}<i>·</i>{/if}
      {#if today.fresh}<span class={{ less: today.due }}><b>{today.fresh.toLocaleString()}</b> new</span>{/if}
    </p>
    <span class="go">{begun ? 'Keep going' : 'Start'}<ArrowRight /></span>
  </a>
{:else if today.next !== null}
  <section class="recall done" aria-labelledby="recall"><h2 id="recall">Recall</h2><p>Nothing due right now</p><span class="when">{nextUp(today.next, now)}</span></section>
{/if}

<style>
  .recall { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 8px 40px; min-height: 104px; padding: 20px 24px 20px 30px; border-radius: 28px; background: var(--ink); color: var(--paper); text-decoration: none; transition: background-color 0.14s ease-out, scale 0.14s ease-out; }
  a.recall:active { scale: 0.992; }
  h2 { font-size: clamp(1.75rem, 1.3rem + 1.4vw, 2.375rem); line-height: 1.04; letter-spacing: -0.034em; }
  a p { display: flex; align-items: baseline; gap: 28px; padding-left: 40px; border-left: 1px solid rgb(243 240 232 / 0.22); color: #cfc8ba; }
  a p b { color: var(--paper); font-size: 2.75rem; line-height: 1; letter-spacing: -0.045em; }
  a .less b { color: inherit; }
  i { display: none; }
  .go { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 56px; padding: 8px 20px 8px 26px; border-radius: 28px; background: var(--paper); color: var(--ink); font-weight: 550; white-space: nowrap; }
  .go :global(svg) { width: 20px; height: 20px; transition: translate 0.28s var(--settle); }
  .done { min-height: 0; padding-block: 18px; grid-template-columns: auto auto 1fr; gap: 4px 20px; background: var(--sunken); color: var(--ink); }
  .done h2 { font-size: 1.25rem; letter-spacing: -0.018em; }
  .done p { color: var(--ink-2); }
  .when { justify-self: end; font-weight: 550; }
  @media (hover: hover) { a.recall:hover { background: var(--ink-hover); } a.recall:hover .go :global(svg) { translate: 3px; } }
  @media (max-width: 699px) {
    .recall { grid-template-columns: minmax(0, 1fr) auto; gap: 2px 16px; min-height: 88px; padding: 16px 16px 16px 22px; }
    h2 { font-size: 1.5rem; }
    .go { grid-area: 1 / 2 / 3; min-height: 52px; padding: 8px 16px 8px 20px; }
    a p { padding: 0; border: 0; flex-wrap: wrap; gap: 0 6px; font-weight: 500; }
    a p b { font: inherit; letter-spacing: inherit; }
    i { display: inline; font-style: normal; }
    .done { grid-template-columns: minmax(0, 1fr) auto; padding: 16px 22px; min-height: 0; }
    .done p { grid-area: 2 / 1 / 3 / 3; }
    .when { grid-area: 1 / 2; text-align: right; }
  }
  @media (forced-colors: active) { .recall { border: 1px solid; } .go { border: 1px solid; } }
</style>
