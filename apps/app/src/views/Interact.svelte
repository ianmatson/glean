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
        {#each steps as [id, name, hint] (id)}<button class={{ microphone: id === 'record' }} aria-pressed={step === id} onclick={() => choose(id)}><i></i><b>{name}</b><span>{hint}</span></button>{/each}
      </div>
    </div>
  {/if}
  {#if step === 'learn'}<Learn {lesson} {items} bind:pictures oncheck={() => choose('check')} />
  {:else if step === 'check'}<Check {lesson} {items} onrecord={() => choose('record')} />
  {:else}<Record {lesson} {items} />{/if}
{/if}

<style>
  .few { display: grid; gap: 14px; justify-items: start; padding-block: 12vh; }
  .steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-block: 1px solid var(--ink); }
  .steps button { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 0 12px; min-height: 58px; padding: 6px 0; border: 0; background: none; text-align: left; line-height: 1.25; }
  .steps i { grid-row: span 2; width: 26px; height: 26px; border-radius: 50%; box-shadow: inset 0 0 0 1.5px var(--on, var(--ink)); }
  .steps b { align-self: end; font-weight: 500; }
  .steps span { align-self: start; font-size: 0.875rem; color: var(--ink-soft); }
  .steps [aria-pressed='true'] i { background: var(--on, var(--ink)); }
  .steps [aria-pressed='true'] b { font-weight: 700; }
  .steps .microphone { --on: var(--record); }
  .steps button:focus-visible { outline-offset: -3px; }
  @media (hover: hover) { .steps [aria-pressed='false']:hover i { background: var(--shade); } }
  @media (max-width: 640px) { .steps button { min-height: 50px; gap: 0 9px; } .steps i { grid-row: 1; width: 22px; height: 22px; } .steps span { display: none; } .steps b { align-self: center; } }
</style>
