<script lang="ts">
  import { library } from '../lib/library.svelte';
  import { nextFor } from '../lib/next';
  import { lessonPool } from '../lib/pool';
  import { plan } from '../lib/practice';
  import { lessonPath, type Activity } from '../lib/route.svelte';
  import { clock, nextUp } from '../lib/soon.svelte';
  import { isChecked, type Item, type Lesson } from '../lib/types';
  import Glyph from './Glyph.svelte';

  /** What can be done with a lesson. Any of it, in any order. */
  let { lesson, items, pass = '', compact = false }: { lesson: Lesson; items: readonly Item[]; pass?: string; compact?: boolean } = $props();
  const recorded = $derived(library.heard(items).length);
  const total = $derived(pass ? library.cardsOf(lesson.id).length : items.length);
  const writing = $derived(items.filter((item) => item.expression && !isChecked(item)).length);
  const written = $derived(items.filter((item) => item.expression).length);
  const laid = $derived(lesson.table.filter((id) => items.some((item) => item.id === id)).length);
  const next = $derived(nextFor(lesson).href);

  const recall = $derived(plan(lessonPool(lesson, new URLSearchParams({ pass })).items, clock.now));
  const paired = $derived(recall.due + recall.fresh > 0 || recall.next !== null);

  type Tile = [activity: Activity, name: string, state: string, ready: boolean];
  const together = $derived<Tile[]>([
    ['table', 'Table', total < 2 ? 'Needs two' : laid > 2 ? `${laid} out` : 'Listen and point', total > 1],
    ['record', 'Record', recorded < total ? (recorded ? `${total - recorded} to go` : 'One at a time') : 'All recorded', total > 0],
    ['check', 'Check', writing ? `${writing} to check` : written ? 'All checked' : recorded ? 'What you wrote' : 'Not yet', recorded + written > 0],
  ]);
  const alone = $derived<Tile[]>([
    ['practice', 'Recall', recall.due ? `${recall.due} due` : recall.fresh ? `${recall.fresh} new` : recall.next !== null ? nextUp(recall.next, clock.now).replace('Next up ', '') : 'Not yet', paired],
    ['review', 'Review', recorded ? 'In order' : 'Not yet', recorded > 0],
    ['quiz', 'Quiz', !recorded ? 'Not yet' : total < 2 ? 'Needs two' : 'Find by ear', recorded > 0 && total > 1],
    ['compare', 'Compare', !recorded ? 'Not yet' : recorded < 2 ? 'Needs two' : 'Side by side', recorded > 1],
    ['listen', 'Listen', recorded ? 'Hands free' : 'Not yet', recorded > 0],
  ]);
</script>

{#snippet group(title: string, tiles: Tile[])}
  <section aria-label={title}>
    <h2>{title}</h2>
    <ul>
      {#each tiles as [activity, name, state, ready] (activity)}
        {const href = $derived(lessonPath(lesson.id, activity, { pass }))}
        <li class={{ first: activity === 'practice' }}>
          <svelte:element this={ready ? 'a' : 'span'} class={['tile', activity, { next: href === next, idle: !ready }]} href={ready ? href : undefined} role={ready ? undefined : 'link'} aria-disabled={ready ? undefined : 'true'}>
            <span class="glyph"><Glyph name={activity} size={28} /></span><b>{name}</b><small>{state}</small>
          </svelte:element>
        </li>
      {/each}
    </ul>
  </section>
{/snippet}

{#if compact}<div class="compact">{@render group('Practice these', [alone[0]!, ...together.slice(1), ...alone.slice(1)])}</div>
{:else}<div class="activities">{@render group('With your speaker', together)}{@render group('On your own', alone)}</div>{/if}

<style>
  .activities { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 5fr); gap: 16px; }
  section { padding: 20px 12px 18px; border-radius: 28px; background: var(--raised); }
  h2 { padding-inline: 12px; font-size: 1.0625rem; letter-spacing: -0.012em; }
  ul { display: flex; margin-top: 14px; }
  li { flex: 1; }
  .tile { display: grid; justify-items: center; gap: 1px; padding: 8px 2px; border-radius: 20px; text-align: center; text-decoration: none; line-height: 1.3; }
  .glyph { display: grid; place-items: center; width: 64px; height: 64px; margin-bottom: 8px; border-radius: 50%; background: var(--paper); transition: background-color 0.14s ease-out, scale 0.14s ease-out; }
  .record .glyph { color: var(--red); }
  .next .glyph { background: var(--ink); color: var(--paper); }
  .record.next .glyph { background: var(--red); color: #fff; }
  .idle { color: var(--ink-2); }
  .idle .glyph { opacity: 0.45; }
  a.tile:active .glyph { scale: 0.95; }
  b { font-size: min(1rem, 3vw); }
  small { font-size: 0.875rem; color: var(--ink-2); }
  .compact ul { flex-wrap: wrap; row-gap: 8px; }
  .compact li { flex: 1 0 33%; }
  .compact .glyph { width: 56px; height: 56px; }
  .compact .first { flex-basis: 100%; }
  .compact .practice { grid-template-columns: auto 1fr; justify-items: start; gap: 0 14px; padding: 6px 12px; text-align: left; }
  .compact .practice .glyph { grid-row: 1 / 3; margin: 0; }
  .compact .practice b { align-self: end; }
  @media (hover: hover) { a.tile:hover .glyph { background: var(--sunken); } a.tile.next:hover .glyph { background: var(--ink-hover); } a.record.next:hover .glyph { background: #bd3323; } }
  @media (max-width: 820px) { .activities { grid-template-columns: minmax(0, 1fr); gap: 12px; } b { font-size: min(1rem, 3.6vw); } }
  /* A row of its own, so the rest keep their room. */
  @media (max-width: 560px) {
    .activities ul { flex-wrap: wrap; row-gap: 4px; }
    .activities li { flex-basis: 20%; }
    .activities .first { flex-basis: 100%; }
    .activities .practice { grid-template-columns: auto 1fr; justify-items: start; gap: 0 14px; padding: 6px 14px; text-align: left; }
    .activities .practice .glyph { grid-row: 1 / 3; margin: 0; }
    .activities .practice b { align-self: end; }
    .activities .practice small { font-size: 0.875rem; }
  }
  @media (max-width: 480px) { section { padding: 15px 6px 8px; } h2 { padding-inline: 14px; } ul { margin-top: 8px; } .tile { padding-block: 6px; } .glyph { width: 54px; height: 54px; margin-bottom: 6px; } b { font-size: min(0.9375rem, 4.8vw); } small { font-size: 0.75rem; } }
</style>
