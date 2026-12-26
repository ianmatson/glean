<script lang="ts">
  import { ArrowRight, Eye, EyeOff, ListMusic, Maximize, Minimize, Plus, Shuffle, Undo2, X } from '@lucide/svelte';
  import AddExpression from '../../components/AddExpression.svelte';
  import AddPictures from '../../components/AddPictures.svelte';
  import FlagButton from '../../components/FlagButton.svelte';
  import Dial from '../../components/Dial.svelte';
  import Scale from '../../components/Scale.svelte';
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

{#snippet leave()}<button class="btn exit" onclick={() => (pictures = false)}><Minimize />Done showing</button>{/snippet}

<main class={['wrap', { pictures, choosing: !!chosen, started: table.length > 2 }]}>
  <section class="surface" aria-label="Pictures on the table">
    {#if !pictures}<p class="coach">{ordered && table.length > 2 ? 'Go through them in order. Point as your helper says each one.' : coach}</p>{/if}
    <Table items={table} {selected} {captions} numbered={ordered} flags={!pictures} around={pictures ? 120 : 250} onpick={(id) => { player.stop(); selected = selected === id ? null : id; }} />
    {#if pictures}{@render leave()}{/if}
  </section>

  {#if !pictures}
    <aside>
      <div class="voice">
        <Dial {clip} size="large" label={clip?.source === 'sample' ? 'Play sample' : 'Play'} />
        <div class="about">
          {#if chosen}
            <div class="named"><h2 class="words">{chosen.cue || 'No reminder yet'}</h2><button class="btn plain icon" aria-label="Close" onclick={() => { player.stop(); selected = null; }}><X /></button></div>
            {#key chosen.id}
              <label class="field"><span class="hidden">How it’s said</span><input class="words" value={chosen.expression} maxlength="500" placeholder="How does it sound?" autocapitalize="off" autocomplete="off" spellcheck="false" onchange={(event) => { const { value } = event.currentTarget; const { id } = chosen; void attempt(() => library.updateItem(id, () => ({ expression: value.trim() }))); }} /></label>
            {/key}
            <div class="row marks">
              <FlagButton item={chosen} />
              {#if table.length > 2}<button class="btn plain" onclick={() => { const { id } = chosen; selected = null; void lay(table.filter((item) => item.id !== id)); }}><Undo2 />Take off</button>{/if}
            </div>
          {:else if lesson.sample}
            <p>Trying this alone? Tap a picture, then play its sample recording. <a href="/animals/credits.txt" target="_blank" rel="noopener">Credits</a></p>
          {:else}
            <p>Tap a picture to hear it or write it down.</p>
          {/if}
        </div>
      </div>

      <div class="go">
        {#if waiting.length}
          <button class="btn main" onclick={() => lay([...table, waiting[0]!])}><Plus /><span>Add the next one <span class="left">{waiting.length} left</span></span></button>
        {:else}
          <button class="btn main" onclick={oncheck}><ArrowRight /><span>Check what you know</span></button>
        {/if}
        <Scale total={items.length} done={table.length} />
      </div>
      <div class="tools">
        {#if ordered}<button class="btn" disabled={!sounds.length} onclick={() => { selected = null; void player.playAll(sounds); }}><ListMusic />Play in order</button>
        {:else}<button class="btn" onclick={() => lay(shuffle(table))}><Shuffle />Mix up</button>{/if}
        <button class="btn" aria-pressed={captions} onclick={() => (captions = !captions)}>{#if captions}<EyeOff />Hide words{:else}<Eye />Show words{/if}</button>
        <button class="btn" onclick={() => { selected = null; pictures = true; }}><Maximize />Only pictures</button>
        <AddPictures lessonId={lesson.id} label="New picture" onTable onadded={(id) => (selected = id)} />
        <AddExpression lessonId={lesson.id} onTable onadded={(id) => (selected = id)} />
      </div>
    </aside>
  {/if}
</main>

<style>
  main { flex: 1; display: grid; grid-template-columns: minmax(0, 1fr) 316px; gap: clamp(24px, 4vw, 56px); padding-block: 18px calc(24px + env(safe-area-inset-bottom)); }
  .surface { display: grid; align-content: start; gap: 18px; }
  .coach { max-width: 44ch; font-size: 1.1875rem; line-height: 1.3; }
  aside { display: grid; gap: 20px; align-content: start; }
  .voice { display: grid; gap: 14px; --dial: 208px; justify-items: center; }
  .about { width: 100%; min-height: 148px; padding-top: 10px; border-top: 1.5px solid var(--ink); }
  .about p { color: var(--ink-soft); }
  .named { display: flex; align-items: center; justify-content: space-between; min-height: 40px; margin-right: -14px; }
  .named h2 { font-size: 1.0625rem; font-weight: 700; letter-spacing: -0.01em; line-height: 1.25; }
  .about input { min-height: 46px; padding-top: 0; font-size: 1.875rem; font-weight: 500; letter-spacing: -0.03em; }
  .about input::placeholder { font-size: 1.125rem; font-weight: 400; letter-spacing: 0; }
  .marks { justify-content: space-between; }
  .go { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding-block: 12px; border-block: 1px solid var(--ink); container-type: inline-size; }
  .left { display: block; font-size: 0.9375rem; font-weight: 400; color: var(--ink-soft); }
  .tools { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .tools :global(.btn) { flex-direction: column; justify-content: start; gap: 6px; font-size: 0.78125rem; line-height: 1.2; text-align: center; }
  main.pictures { grid-template-columns: minmax(0, 1fr); align-content: center; padding-top: calc(24px + env(safe-area-inset-top)); }
  .pictures .surface { justify-items: center; }
  @media (max-width: 860px) {
    main { display: flex; flex-direction: column; gap: 20px; padding-inline: 0; padding-bottom: 0; }
    .surface { padding-inline: var(--gutter); flex: 1; }
    .surface :global(.table) { justify-self: center; }
    aside { position: sticky; bottom: 0; z-index: 3; gap: 0; padding: 0 var(--gutter) env(safe-area-inset-bottom); background: var(--paper); border-top: 1.5px solid var(--ink); }
    .voice { grid-template-columns: auto minmax(0, 1fr); gap: 16px; align-items: center; --dial: 124px; padding-block: 10px; }
    .about { min-height: 0; padding: 0; border: 0; }
    /* Nothing chosen: only the hint, so the pictures keep the room. */
    main:not(.choosing) .voice { grid-template-columns: minmax(0, 1fr); border-bottom: 1px solid var(--ink); }
    main:not(.choosing) .voice > :global(:not(.about)), main.started:not(.choosing) .voice { display: none; }
    .go { border-top: 0; padding-block: 10px; }
    /* One thing at a time: the picture being discussed stays in view. */
    .choosing { --covered: 190px; }
    .choosing .go, .choosing .tools { display: none; }
    .tools { padding-block: 10px; }
  }
  @media (max-width: 640px) and (max-height: 720px) { main { --pair-short: 4 / 3; } .surface { gap: 14px; } .tools { padding-block: 6px; } }
  @media (max-width: 420px) { .marks { gap: 0 12px; } }
</style>
