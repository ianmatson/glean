<script lang="ts">
  import { ArrowRight, Flag, Pencil, Volume2 } from '@lucide/svelte';
  import AddExpression from '../components/AddExpression.svelte';
  import AddPictures from '../components/AddPictures.svelte';
  import Confirm from '../components/Confirm.svelte';
  import ItemEditor from '../components/ItemEditor.svelte';
  import Picture from '../components/Picture.svelte';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import { go, lessonPath } from '../lib/route.svelte';
  import { levelOf, type Lesson } from '../lib/types';

  let { lesson }: { lesson: Lesson } = $props();
  const items = $derived(library.itemsOf(lesson.id));
  let editing = $state<string | null>(null);
  const edited = $derived(items.find((item) => item.id === editing));

  async function remove() {
    if ((await attempt(async () => { await library.deleteLesson(lesson.id); return true; })) === true) go('#/');
  }
</script>

<main class="wrap">
  <div class="intro">
    <div>
      <h2>{items.length ? 'Your pictures' : 'Choose a few pictures'}</h2>
      <p class="soft">{items.length < 2 ? 'Two are enough to begin. Pick things your helper will know at a glance.' : `${levelOf(lesson.level).blurb} Reminders are for you, not checked translations.`}</p>
    </div>
    <div class="row"><AddPictures lessonId={lesson.id} label="Add pictures" main={items.length < 2} many /><AddExpression lessonId={lesson.id} /></div>
  </div>

  {#if items.length}
    <ol>
      {#each items as item, index (item.id)}
        <li>
          <button class="photo" onclick={() => (editing = item.id)} aria-label="Edit {item.cue || `item ${index + 1}`}">
            <Picture {item} />
            <span class="edit"><Pencil size={18} /></span>
            <span class="signs">
              {#if library.mainClip(item)}<span><Volume2 size={17} /><span class="hidden">Has sound</span></span>{/if}
              {#if item.flagged}<span><Flag size={17} fill="currentColor" /><span class="hidden">Difficult</span></span>{/if}
            </span>
          </button>
          <input
            aria-label="Reminder for item {index + 1}" value={item.cue} maxlength="200" placeholder="What is this?"
            onchange={(event) => { const { value } = event.currentTarget; void attempt(() => library.updateItem(item.id, () => ({ cue: value.trim() }))); }}
          />
          {#if item.expression}<p class="words">{item.expression}</p>{/if}
        </li>
      {/each}
    </ol>
  {:else}
    <div class="blank" aria-hidden="true"><span></span><span></span></div>
  {/if}

  {#if items.length >= 2}
    <div class="next"><p>Ready when you are. Begin with two and add the rest as you go.</p><a class="btn main" href={lessonPath(lesson.id, 'interact')}>Sit down together<ArrowRight size={20} /></a></div>
  {/if}

  <details>
    <summary>Lesson settings</summary>
    <div class="settings">
      <label class="field"><span>Lesson name</span><input value={lesson.title} maxlength="100" onchange={(event) => { const title = event.currentTarget.value.trim(); if (title) void attempt(() => library.updateLesson(lesson.id, () => ({ title }))); else event.currentTarget.value = lesson.title; }} /></label>
      <Confirm label="Delete lesson" question="Delete this lesson, its pictures and recordings?" onconfirm={remove} />
    </div>
  </details>
</main>

{#if edited}<ItemEditor item={edited} onclose={() => (editing = null)} />{/if}

<style>
  main { display: grid; gap: 28px; padding-block: clamp(20px, 3.5vw, 40px) 48px; }
  .intro { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: end; gap: 18px 32px; }
  .intro p { max-width: 56ch; margin-top: 4px; }
  h2 { font-size: clamp(1.5rem, 1.2rem + 1.4vw, 2rem); }
  ol { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(210px, 44%), 1fr)); gap: 26px 20px; }
  li { display: grid; gap: 8px; align-content: start; }
  .photo { container-type: inline-size; position: relative; display: block; width: 100%; aspect-ratio: 1; padding: 0; border: 0; border-radius: 4px; overflow: hidden; background: var(--lilac-pale); }
  .photo:focus-visible { outline-color: var(--leaf); }
  .edit, .signs span:not(.hidden) { display: grid; place-content: center; width: 36px; height: 36px; border-radius: 50%; background: #fff; color: var(--leaf); }
  .edit { position: absolute; right: 8px; top: 8px; }
  .signs { position: absolute; left: 8px; bottom: 8px; display: flex; gap: 6px; }
  li p { padding-inline: 4px; font-size: 1.125rem; }
  .blank { display: grid; grid-template-columns: repeat(2, minmax(0, 260px)); gap: 20px; }
  .blank span { aspect-ratio: 1; border: 2px dashed #a893d1; border-radius: 4px; background: var(--lilac-pale); }
  .next { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px 24px; padding: 20px clamp(18px, 3vw, 28px); border-radius: 16px; background: var(--lilac); font-size: 1.125rem; }
  summary { display: inline-flex; align-items: center; min-height: 48px; cursor: pointer; font-weight: 650; text-decoration: underline; text-underline-offset: 0.2em; }
  .settings { display: grid; gap: 18px; justify-items: start; max-width: 520px; padding-top: 8px; }
  .settings .field { width: 100%; }
</style>
