<script lang="ts">
  import { ArrowRight, Shuffle } from '@lucide/svelte';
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
    {:else if picked}<h2>Is that the one?</h2><div class="row"><button class="btn main" onclick={yes}>Yes</button><button class="btn" onclick={() => (correcting = true)}>No, another one</button></div>
    {:else if missedItem}<h2 class="words">{missedItem.cue || missedItem.expression || 'That one'}</h2><div class="row"><span>Worth another round?</span><FlagButton item={missedItem} /></div>
    {:else}<h2>Ask your helper to say one. Tap what you hear.</h2><p>Nothing is being recorded.</p>{/if}
  </div>
  <Table items={table} selected={picked} onpick={pick} around={370} />
  <div class="foot">
    <p>{right || wrong ? `${right} right, ${wrong} missed` : `${table.length} on the table`}</p>
    <div class="row"><button class="btn" onclick={() => { picked = missed = null; correcting = false; order = shuffle(order); }}><Shuffle size={20} />Mix up</button><button class="btn" onclick={onrecord}>Go on to recording<ArrowRight size={20} /></button></div>
  </div>
</main>

<style>
  main { flex: 1; display: grid; align-content: start; gap: 22px; padding-block: 18px calc(24px + env(safe-area-inset-bottom)); }
  .ask { display: grid; justify-items: center; align-content: center; gap: 8px; min-height: 104px; text-align: center; }
  h2 { font-size: clamp(1.3rem, 1.1rem + 1vw, 1.75rem); }
  .ask .btn:not(.main) { background: #fff; }
  .foot { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; }
</style>
