<script lang="ts">
  import { ArrowLeftRight } from '@lucide/svelte';
  import { attempt } from '../lib/notice.svelte';
  import { entriesOf, readList, type Entry } from '../lib/paste';
  import Choose from './Choose.svelte';
  import Sheet from './Sheet.svelte';

  /** Takes a list from anywhere: a message, a spreadsheet, a page of notes. */
  let { onadd, onclose, steps = false }: { onadd: (entries: Entry[]) => Promise<unknown>; onclose: () => void; steps?: boolean } = $props();
  let text = $state('');
  let single = $state<'cue' | 'expression'>('cue');
  let turned = $state(false);
  let joined = $state(false);
  let busy = $state(false);

  const list = $derived(readList(text));
  const two = $derived(!!list.split && !joined);
  const entries = $derived(entriesOf(list, two ? (turned ? 'expression-cue' : 'cue-expression') : single));
  const SHOWN = 6;

  async function add(close: () => void) {
    busy = true;
    await attempt(async () => {
      await onadd(entries);
      close();
    });
    busy = false;
  }
</script>

<Sheet title="Paste a list" {onclose}>
  <div class="paste">
    <label class="field">
      <span>One on each line</span>
      <!-- svelte-ignore a11y_autofocus -->
      <textarea bind:value={text} rows="6" autofocus placeholder={steps ? 'Get everything ready\nHeat the water\nPour it' : 'Good morning\nWhere is the market?\nI’m on my way'}></textarea>
      <small>Numbers and bullets are left out. Two columns work too, straight from a spreadsheet.</small>
    </label>
    {#if entries.length}
      <div class="kind">
        {#if two}
          <button class="btn small on-raised" onclick={() => (turned = !turned)}><ArrowLeftRight />Swap columns</button>
          <button class="btn small quiet" onclick={() => (joined = true)}>It’s one column</button>
        {:else}
          <Choose label="These are" value={single} options={[{ value: 'cue', label: 'My reminders' }, { value: 'expression', label: 'Words to learn' }]} onchange={(value) => (single = value)} />
        {/if}
      </div>
      <table>
        <thead class={{ hidden: !two }}><tr><th>Your reminder</th><th>What they say</th></tr></thead>
        <tbody>
          {#each entries.slice(0, SHOWN) as entry, i (i)}<tr>{#if entry.cue || two}<td dir="auto">{entry.cue}</td>{/if}{#if entry.expression || two}<td class="said" dir="auto">{entry.expression}</td>{/if}</tr>{/each}
        </tbody>
      </table>
      {#if entries.length > SHOWN}<p class="soft small">and {entries.length - SHOWN} more</p>{/if}
    {/if}
  </div>
  {#snippet foot(close)}<button class="btn primary" disabled={!entries.length || busy} onclick={() => add(close)}>{entries.length ? `Add ${entries.length}` : 'Add'}</button>{/snippet}
</Sheet>

<style>
  .paste { display: grid; gap: 18px; }
  .kind { display: flex; flex-wrap: wrap; gap: 8px; }
  table { width: 100%; border-collapse: collapse; text-align: left; }
  th { padding: 0 12px 6px 0; font-size: 0.875rem; font-weight: 500; color: var(--ink-2); }
  td { width: 50%; padding: 7px 12px 7px 0; vertical-align: baseline; line-height: 1.35; overflow-wrap: anywhere; }
  td.said { font-size: 1.1875rem; }
</style>
