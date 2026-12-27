<script lang="ts">
  import { ClipboardList, Move, Type } from '@lucide/svelte';
  import Activities from '../components/Activities.svelte';
  import AddPictures from '../components/AddPictures.svelte';
  import Arrange from '../components/Arrange.svelte';
  import ItemCard from '../components/ItemCard.svelte';
  import ItemSheet from '../components/ItemSheet.svelte';
  import LessonHead from '../components/LessonHead.svelte';
  import PasteSheet from '../components/PasteSheet.svelte';
  import WordSheet from '../components/WordSheet.svelte';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import { creditsOf } from '../lib/sample';
  import type { Item, Lesson } from '../lib/types';

  let { lesson }: { lesson: Lesson } = $props();
  const items = $derived([...library.cardsOf(lesson.id), ...library.keptFrom(lesson.id), ...library.tellingsOf(lesson.id)]);
  let editing = $state<string | null>(null);
  let sheet = $state<'' | 'paste' | 'word'>('');
  let arranging = $state.raw<Item[] | null>(null);
  let adder = $state<AddPictures>();
  let over = $state(false);

  const add = (image: Blob, cue: string) => library.addItem(lesson.id, { image, cue });

  async function arranged() {
    const order = arranging!.map((item) => item.id);
    await attempt(() => library.reorder(lesson.id, order));
    arranging = null;
  }

  function drop(event: DragEvent) {
    over = false;
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    void adder?.take(event.dataTransfer.files);
  }
</script>

<svelte:document ondragover={(event) => { if (event.dataTransfer?.types.includes('Files')) { event.preventDefault(); over = true; } }} ondragleave={(event) => { if (!event.relatedTarget) over = false; }} ondrop={drop} />

<main class={['wrap', { over }]}>
  <LessonHead {lesson}>
    {#snippet menu(close)}<button role="menuitem" disabled={items.length < 2} onclick={() => { close(); arranging = library.cardsOf(lesson.id); }}><Move />Change the order</button>{/snippet}
  </LessonHead>

  {#if arranging}
    <section class="arrange"><Arrange bind:items={arranging} /><div class="done"><button class="btn primary" onclick={arranged}>Done</button></div></section>
  {:else}
    {#if items.length}<Activities {lesson} {items} />{/if}
    <section class="words" aria-labelledby="words">
      <div class="head">
        <h2 id="words">{items.length ? `${items.length} ${items.length === 1 ? 'word' : 'words'}` : 'What will you learn first?'}</h2>
        <div class="add">
          <AddPictures bind:this={adder} class={['btn small', { primary: !items.length }]} onpicture={add} />
          <button class="btn small" onclick={() => (sheet = 'word')}><Type />Add an expression</button>
          <button class="btn small" onclick={() => (sheet = 'paste')}><ClipboardList />Paste a list</button>
        </div>
      </div>
      {#if items.length}
        <ul>{#each items as item, n (item.id)}<li><ItemCard {item} {n} onopen={() => (editing = item.id)} /></li>{/each}</ul>
      {:else}
        <p class="soft hint">Bring pictures of things your speaker will know at a glance. Two are enough to sit down together.</p>
        <div class="blank" aria-hidden="true"><span></span><span></span><span></span></div>
      {/if}
      {#if lesson.sample}<p class="soft small">The voice is from Lingua Libre. <a href={creditsOf(lesson.id)} target="_blank" rel="noopener">Sample credits</a></p>{/if}
    </section>
  {/if}
</main>

{#if editing}<ItemSheet bind:id={editing} among={items} onclose={() => (editing = null)} />{/if}
{#if sheet === 'paste'}<PasteSheet onadd={(entries) => library.addList(lesson.id, entries)} onclose={() => (sheet = '')} />{/if}
{#if sheet === 'word'}<WordSheet title="Add an expression" onadd={(entry) => library.addItem(lesson.id, entry)} onclose={() => (sheet = '')} />{/if}

<style>
  main { display: grid; gap: clamp(24px, 4vh, 40px); align-content: start; padding-block: calc(18px + env(safe-area-inset-top)) 80px; }
  .over { outline: 4px solid var(--gold); outline-offset: -12px; border-radius: 36px; }
  .head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px 24px; margin-bottom: 20px; }
  .head h2 { font-size: 1.5rem; letter-spacing: -0.026em; }
  .add { display: flex; gap: 8px; }
  .add > :global(*) { flex: none; }
  ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(max(150px, 15%), 1fr)); gap: 28px 20px; margin-bottom: 28px; }
  .hint { max-width: 46ch; margin: -8px 0 22px; }
  .blank { display: grid; grid-template-columns: repeat(3, minmax(0, 220px)); gap: 20px; }
  .blank span { aspect-ratio: 1; border-radius: var(--round); background: var(--sunken); }
  .blank span + span { opacity: 0.62; }
  .blank span:last-child { opacity: 0.3; }
  .done { position: sticky; bottom: 20px; display: flex; justify-content: center; margin-top: 28px; }
  .done .btn { box-shadow: 0 0 0 5px var(--paper); }
  @media (max-width: 699px) {
    .add { margin-inline: calc(-1 * var(--gutter)); padding: 3px var(--gutter); overflow-x: auto; scrollbar-width: none; max-width: 100vw; }
    ul { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 22px 14px; }
    .blank { gap: 14px; }
  }
</style>
