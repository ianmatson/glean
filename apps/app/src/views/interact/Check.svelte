<script lang="ts">
  import { ArrowRight, Check, Shuffle, X } from '@lucide/svelte';
  import Table from '../../components/Table.svelte';
  import FlagButton from '../../components/FlagButton.svelte';
  import { library } from '../../lib/library.svelte';
  import { attempt } from '../../lib/notice.svelte';
  import { shuffle } from '../../lib/quiz';
  import type { Item, Lesson } from '../../lib/types';

  let { lesson, items, onrecord }: { lesson: Lesson; items: Item[]; onrecord: () => void } = $props();

  // The same pictures that were just being learned, in a new order.
  function start() {
    const learned = items.filter((item) => lesson.table.includes(item.id));
    return shuffle(learned.length > 1 ? learned : items.slice(0, 2)).map((item) => item.id);
  }
  let order = $state(start());
  let picked = $state<string | null>(null);
  let correcting = $state(false);
  let missed = $state<string | null>(null);
  let right = $state(0);
  let wrong = $state(0);
  const table = $derived(order.map((id) => items.find((item) => item.id === id)).filter((item) => !!item));
  const missedItem = $derived(items.find((item) => item.id === missed));

  function pick(id: string) {
    if (correcting) {
      correcting = false;
      picked = null;
      missed = id;
      wrong++;
      void attempt(() => library.answer(id, false));
    } else {
      missed = null;
      picked = picked === id ? null : id;
    }
  }

  function yes() {
    const id = picked!;
    picked = null;
    right++;
    void attempt(() => library.answer(id, true));
    order = shuffle(order);
  }
</script>

<main class="wrap">
  <div class="ask" aria-live="polite">
    {#if correcting}<h2>Which one did they mean?</h2><p>Tap it, and hear it once more.</p>
    {:else if picked}<h2>Is that the one?</h2><div class="row"><button class="btn main" onclick={yes}><Check />Yes</button><button class="btn" onclick={() => (correcting = true)}><X />No, another one</button></div>
    {:else if missedItem}<h2 class="words">{missedItem.cue || missedItem.expression || 'That one'}</h2><div class="row"><span>Worth another round?</span><FlagButton item={missedItem} /></div>
    {:else}<h2>Ask your helper to say one. Tap what you hear.</h2><p>Nothing is being recorded.</p>{/if}
  </div>
  <div class="foot">
    <p>{right || wrong ? `${right} right, ${wrong} missed` : `${table.length} on the table`}</p>
    <div class="row"><button class="btn" onclick={() => { picked = missed = null; correcting = false; order = shuffle(order); }}><Shuffle />Mix up</button><button class="btn" onclick={onrecord}><ArrowRight />Go on to recording</button></div>
  </div>
  <Table items={table} selected={picked} onpick={pick} around={190} />
</main>

<style>
  main { flex: 1; display: grid; grid-template-columns: minmax(0, 4fr) minmax(0, 8fr); grid-template-rows: auto 1fr; gap: 24px clamp(24px, 5vw, 72px); padding-block: 22px calc(24px + env(safe-area-inset-bottom)); }
  main > :global(.table) { grid-area: 1 / 2 / span 2; align-self: start; }
  .ask { display: grid; justify-items: start; align-content: start; gap: 14px; min-height: 196px; }
  .ask .row { flex-direction: column; align-items: flex-start; }
  .foot { display: grid; align-content: start; gap: 14px; padding-top: 12px; border-top: 1px solid var(--ink); font-variant-numeric: tabular-nums; }
  .foot .row { flex-direction: column; align-items: flex-start; }
  @media (max-width: 760px), (max-width: 900px) and (orientation: portrait) {
    main { grid-template: none / minmax(0, 1fr); gap: 16px; }
    main > :global(.table) { --around: 440px !important; grid-area: auto; }
    .ask { min-height: 112px; align-content: center; gap: 8px; }
    .ask .row, .foot .row { flex-direction: row; align-items: center; }
    .foot { order: 1; grid-template-columns: 1fr auto; align-items: center; }
  }
  @media (max-width: 560px) { .foot { grid-template-columns: minmax(0, 1fr); } }
</style>
