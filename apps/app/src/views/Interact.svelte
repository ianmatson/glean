<script lang="ts">
  import type { Lesson } from '../lib/types';
  import { library } from '../lib/library.svelte';
  import { player } from '../lib/player.svelte';
  import { recorder } from '../lib/recorder.svelte';
  import AddPictures from '../components/AddPictures.svelte';
  import Check from './interact/Check.svelte';
  import Learn from './interact/Learn.svelte';
  import Record from './interact/Record.svelte';

  let { lesson, pictures = $bindable() }: { lesson: Lesson; pictures: boolean } = $props();
  const items = $derived(library.itemsOf(lesson.id));
  type Step = 'learn' | 'check' | 'record';
  let step = $state<Step>('learn');
  const steps: [Step, string, string][] = [['learn', 'Learn', 'from two pictures up'], ['check', 'Check', 'without recording'], ['record', 'Record', 'when you’re both ready']];

  function choose(next: Step) {
    player.stop();
    void recorder.stop();
    step = next;
  }
</script>

{#if items.length < 2}
  <main class="wrap few">
    <h2>Two pictures to begin</h2>
    <p>{items.length ? 'Add one more, so there’s something to tell apart.' : 'Add two things your helper will know at a glance.'}</p>
    <AddPictures lessonId={lesson.id} label="Add pictures" main many />
  </main>
{:else}
  {#if !pictures}
    <div class="wrap">
      <div class="steps" role="group" aria-label="With your helper">
        {#each steps as [id, name, hint] (id)}<button aria-pressed={step === id} onclick={() => choose(id)}><b>{name}</b><span>{hint}</span></button>{/each}
      </div>
    </div>
  {/if}
  {#if step === 'learn'}<Learn {lesson} {items} bind:pictures oncheck={() => choose('check')} />
  {:else if step === 'check'}<Check {lesson} {items} onrecord={() => choose('record')} />
  {:else}<Record {lesson} {items} />{/if}
{/if}

<style>
  .few { display: grid; gap: 16px; justify-items: start; padding-block: 12vh; }
  .steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-radius: var(--radius); overflow: hidden; background: rgb(255 255 255 / 0.42); }
  .steps button { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; gap: 0 8px; min-height: 50px; padding: 10px; border: 0; background: none; color: var(--leaf); align-content: center; }
  .steps button[aria-pressed='true'] { background: var(--leaf); color: #fff; }
  .steps button:focus-visible { outline-offset: -5px; }
  @media (max-width: 900px) { .steps span { display: none; } }
</style>
