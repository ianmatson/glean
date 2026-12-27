<script lang="ts">
  import { Plus } from '@lucide/svelte';
  import { library, newId } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import type { Lesson } from '../lib/types';
  import Menu from './Menu.svelte';
  import Sheet from './Sheet.svelte';

  /** The same steps, told in different ways. Each keeps its own words and recordings. */
  let { lesson, pass, onpick }: { lesson: Lesson; pass: string; onpick: (id: string) => void } = $props();
  const passes = $derived([{ id: '', name: 'First telling' }, ...(lesson.passes ?? [])]);
  const IDEAS = [
    ['Questions and answers', 'Ask about each step, and hear the answer'],
    ['As instructions', 'Take this. Now do that.'],
    ['Someone else doing it', 'What they do, step by step'],
    ['As it happened yesterday', 'All of it, once it’s over'],
    ['What is done to it', 'The water is boiled, the cup is filled'],
  ] as const;
  const left = $derived(IDEAS.filter(([name]) => !lesson.passes?.some((entry) => entry.name === name)));
  let naming = $state(false);
  let name = $state('');

  async function add(title: string) {
    if (!title.trim()) return;
    const id = newId();
    await attempt(async () => {
      await library.updateLesson(lesson.id, (now) => ({ passes: [...(now.passes ?? []), { id, name: title.trim() }] }));
      onpick(id);
    });
    name = '';
  }
</script>

<div class="passes" role="group" aria-label="Ways of telling it">
  {#each passes as entry (entry.id)}<button class={['btn small', { picked: entry.id === pass }]} aria-pressed={entry.id === pass} onclick={() => onpick(entry.id)}>{entry.name}</button>{/each}
  <Menu class="btn small quiet" align="start">
    {#snippet trigger()}<Plus />Tell it another way{/snippet}
    {#snippet children(close)}
      {#each left as [title, hint] (title)}<button role="menuitem" onclick={() => { close(); void add(title); }}><span>{title}<small>{hint}</small></span></button>{/each}
      <hr />
      <button role="menuitem" onclick={() => { close(); naming = true; }}><span>Something else</span></button>
    {/snippet}
  </Menu>
</div>

{#if naming}
  <Sheet title="Tell it another way" onclose={() => (naming = false)}>
    {#snippet children(close)}
      <form id="pass" onsubmit={(event) => { event.preventDefault(); void add(name).then(close); }}>
        <!-- svelte-ignore a11y_autofocus -->
        <label class="field"><span>What’s different about it</span><input bind:value={name} maxlength="60" autocomplete="off" autofocus placeholder="As told to a child" /></label>
      </form>
    {/snippet}
    {#snippet foot()}<button class="btn primary" form="pass" disabled={!name.trim()}>Add</button>{/snippet}
  </Sheet>
{/if}

<style>
  .passes { display: flex; gap: 8px; margin-inline: calc(-1 * var(--gutter)); padding: 3px var(--gutter); overflow-x: auto; scrollbar-width: none; }
  .passes > :global(*) { flex: none; }
  .picked { background: var(--ink); color: var(--paper); }
  @media (hover: hover) { .picked:hover:not(:disabled) { background: var(--ink-hover); } }
</style>
