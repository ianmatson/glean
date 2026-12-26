<script lang="ts">
  import { Eye, EyeOff, ListVideo, Maximize, Minimize, Plus, Shuffle, Undo2, X } from '@lucide/svelte';
  import AddExpression from '../../components/AddExpression.svelte';
  import AddPictures from '../../components/AddPictures.svelte';
  import FlagButton from '../../components/FlagButton.svelte';
  import PlayButton from '../../components/PlayButton.svelte';
  import Table from '../../components/Table.svelte';
  import { library } from '../../lib/library.svelte';
  import { attempt } from '../../lib/notice.svelte';
  import { player } from '../../lib/player.svelte';
  import { shuffle } from '../../lib/quiz';
  import { levelOf, type Item, type Lesson } from '../../lib/types';

  let { lesson, items, pictures = $bindable(), oncheck }: { lesson: Lesson; items: Item[]; pictures: boolean; oncheck: () => void } = $props();
  const ordered = $derived(levelOf(lesson.level).ordered);
  let selected = $state<string | null>(null);
  let captions = $state(false);

  // Always at least two on the table, whatever was saved or since deleted.
  const table = $derived.by(() => {
    const kept = lesson.table.map((id) => items.find((item) => item.id === id)).filter((item) => !!item);
    const laid = [...kept, ...items.filter((item) => !kept.includes(item)).slice(0, Math.max(0, 2 - kept.length))];
    return ordered ? laid.toSorted((a, b) => a.order - b.order) : laid;
  });
  const waiting = $derived(items.filter((item) => !table.includes(item)));
  const chosen = $derived(table.find((item) => item.id === selected));
  const clip = $derived(chosen && library.mainClip(chosen));
  const sounds = $derived(table.map((item) => library.mainClip(item)).filter((entry) => !!entry));

  const lay = (next: Item[]) => attempt(() => library.updateLesson(lesson.id, () => ({ table: next.map((item) => item.id) })));

  const coach = $derived(
    table.length <= 2 ? 'Point to each one. Let your helper say it a few times, and just listen.'
    : waiting.length ? 'Ask where each one is and point to it. Add another when these feel easy.'
    : 'Everything is on the table. Mix it up and go round again.',
  );
</script>

{#snippet leave()}<button class="btn exit" onclick={() => (pictures = false)}><Minimize size={20} />Done showing</button>{/snippet}

<main class={['wrap', { pictures, choosing: !!chosen }]}>
  <section class="surface" aria-label="Pictures on the table">
    {#if !pictures}<p class="coach">{ordered && table.length > 2 ? 'Go through them in order. Point as your helper says each one.' : coach}</p>{/if}
    <Table items={table} {selected} {captions} numbered={ordered} flags={!pictures} around={pictures ? 110 : captions ? 410 : 290} onpick={(id) => { player.stop(); selected = selected === id ? null : id; }} />
    {#if pictures}{@render leave()}{/if}
  </section>

  {#if !pictures}
    <aside>
      {#if chosen}
        <div class="chosen">
          <div class="row spread"><h2 class="words">{chosen.cue || 'No reminder yet'}</h2><div class="row tight"><FlagButton item={chosen} /><button class="btn plain icon" aria-label="Close" onclick={() => { player.stop(); selected = null; }}><X size={22} /></button></div></div>
          {#key chosen.id}
            <label class="field"><span class="hidden">How it’s said</span><input class="words" value={chosen.expression} maxlength="500" placeholder="How does it sound to you?" autocapitalize="off" autocomplete="off" spellcheck="false" onchange={(event) => { const { value } = event.currentTarget; const { id } = chosen; void attempt(() => library.updateItem(id, () => ({ expression: value.trim() }))); }} /></label>
          {/key}
          <div class="row tight">
            {#if clip}<PlayButton {clip} label={clip.source === 'sample' ? 'Play sample' : 'Play'} />{/if}
            {#if table.length > 2}<button class="btn plain" onclick={() => { const { id } = chosen; selected = null; void lay(table.filter((item) => item.id !== id)); }}><Undo2 size={19} />Take off</button>{/if}
          </div>
        </div>
      {:else if lesson.sample}
        <p class="alone">Trying this alone? Tap a picture, then play its sample recording. <a href="/animals/credits.txt" target="_blank" rel="noopener">Credits</a></p>
      {/if}

      {#if waiting.length}
        <button class="btn main big" onclick={() => lay([...table, waiting[0]!])}><Plus size={22} />Add the next one <span class="left">{waiting.length} left</span></button>
      {:else}
        <button class="btn main big" onclick={oncheck}>Check what you know</button>
      {/if}
      <div class="tools">
        {#if ordered}<button class="btn" disabled={!sounds.length} onclick={() => { selected = null; void player.playAll(sounds); }}><ListVideo size={20} />Play in order</button>
        {:else}<button class="btn" onclick={() => lay(shuffle(table))}><Shuffle size={20} />Mix up</button>{/if}
        <button class="btn" aria-pressed={captions} onclick={() => (captions = !captions)}>{#if captions}<EyeOff size={20} />Hide words{:else}<Eye size={20} />Show words{/if}</button>
        <button class="btn" onclick={() => { selected = null; pictures = true; }}><Maximize size={20} />Only pictures</button>
        <AddPictures lessonId={lesson.id} label="New picture" onTable onadded={(id) => (selected = id)} />
        <AddExpression lessonId={lesson.id} onTable onadded={(id) => (selected = id)} />
      </div>
    </aside>
  {/if}
</main>

<style>
  main { flex: 1; display: grid; grid-template-columns: minmax(0, 1fr) 332px; gap: clamp(20px, 3vw, 40px); padding-block: 18px calc(24px + env(safe-area-inset-bottom)); }
  .surface { display: grid; align-content: start; gap: clamp(18px, 3vh, 30px); }
  .coach { max-width: 38em; margin-inline: auto; text-align: center; font: 700 clamp(1.1rem, 1rem + 0.6vw, 1.35rem)/1.4 var(--words); text-wrap: balance; }
  aside { display: grid; gap: 14px; align-content: start; padding: 18px; border-radius: 16px; background: #fff; align-self: start; }
  .chosen { display: grid; gap: 12px; padding-bottom: 14px; border-bottom: 1px solid var(--lilac-line); }
  .spread { justify-content: space-between; flex-wrap: nowrap; }
  .chosen input { font-size: 1.2rem; }
  .tight { gap: 4px; flex-wrap: nowrap; margin-right: -10px; }
  .big { width: 100%; min-height: 58px; font-size: 1.125rem; }
  .left { font-weight: 450; opacity: 0.85; }
  .tools { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .tools :global(.btn) { gap: 7px; padding-inline: 6px; border-color: var(--lilac-line); font-size: 1rem; white-space: nowrap; }
  .tools :global(> button.btn:last-of-type) { grid-column: 1 / -1; }
  main.pictures { grid-template-columns: minmax(0, 1fr); align-content: center; padding-top: calc(24px + env(safe-area-inset-top)); }
  .exit { justify-self: center; background: #fff; border-color: #fff; }
  @media (max-width: 860px) {
    main { display: flex; flex-direction: column; padding-inline: 0; padding-bottom: 0; }
    .surface { padding-inline: var(--gutter); flex: 1; }
    aside { position: sticky; bottom: 0; z-index: 3; align-self: stretch; gap: 10px; border-radius: 18px 18px 0 0; padding: 14px var(--gutter) calc(14px + env(safe-area-inset-bottom)); box-shadow: 0 -8px 24px rgb(10 44 34 / 0.16); }
    /* One thing at a time: the picture being discussed stays in view. */
    .choosing { --covered: 250px; }
    .choosing .big, .choosing .tools { display: none; }
    .choosing .chosen { padding: 0; border: 0; }
    .choosing .surface { padding-bottom: 24px; }
    .tools { display: flex; overflow-x: auto; margin-inline: calc(-1 * var(--gutter)); padding: 3px var(--gutter); scrollbar-width: none; }
    .tools :global(.btn) { flex: none; padding-inline: 14px; }
  }
</style>
