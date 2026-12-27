<script lang="ts">
  import { ArrowRight, ClipboardList, ImagePlus } from '@lucide/svelte';
  import { IDEAS, type Idea } from '../lib/ideas';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import type { Entry } from '../lib/paste';
  import { lessonPath, router } from '../lib/route.svelte';
  import { LEVELS, type Language, type Level } from '../lib/types';
  import AddPictures from './AddPictures.svelte';
  import PasteSheet from './PasteSheet.svelte';
  import Poster from './Poster.svelte';

  /** Somewhere to begin: something of your own, or an idea to make your own. */
  let { language }: { language: Language } = $props();
  let pasting = $state(false);
  let made = '';
  let opened = '';

  const open = (id: string) => router.replace(lessonPath(id));
  const begin = (level: Level, idea?: Idea) => attempt(async () => open(await library.createLesson({ languageId: language.id, level, title: idea?.title, idea: idea?.id, about: idea?.about, cues: idea?.cues?.map((cue) => ({ cue })) })));

  async function picture(image: Blob, cue: string) {
    await library.addItem(made, { image, cue });
    if (opened === made) return; // the rest arrive while they look at the first
    opened = made;
    open(made);
  }

  const fromList = async (entries: Entry[]) => open(await library.createLesson({ languageId: language.id, level: 'words', cues: entries }));
</script>

<div class="own">
  <AddPictures class="way pictures" label="Your own pictures" before={async () => (made = await library.createLesson({ languageId: language.id, level: 'words' }))} onpicture={picture}>
    <ImagePlus size={26} /><b>Your own pictures</b><span>Things you see every day. Two are enough to begin.</span>
  </AddPictures>
  <button class="way" onclick={() => (pasting = true)}><ClipboardList size={26} /><b>A list of words or phrases</b><span>Paste it from anywhere, one on each line.</span></button>
</div>

{#each LEVELS as level, i (level.id)}
  <section class="rise" style:--n={i + 1} aria-labelledby="start-{level.id}">
    <div class="head">
      <div><h2 id="start-{level.id}">{level.name}</h2><p class="soft">{level.blurb}</p></div>
      <button class="btn small" onclick={() => begin(level.id)}>{level.id === 'words' ? 'Empty lesson' : level.id === 'routines' ? 'Your own routine' : 'Your own story'}</button>
    </div>
    <ul>
      {#each IDEAS.filter((idea) => idea.level === level.id) as idea (idea.id)}
        <li>
          <button class="idea" onclick={() => begin(level.id, idea)}>
            <span class="art"><Poster of={idea.id} /></span>
            <b>{idea.title}</b><span class="soft small">{idea.blurb}</span>
            <span class="go" aria-hidden="true"><ArrowRight size={20} /></span>
          </button>
        </li>
      {/each}
    </ul>
  </section>
{/each}

{#if pasting}<PasteSheet onadd={fromList} onclose={() => (pasting = false)} />{/if}

<style>
  .own { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
  .own :global(.way) { display: grid; align-content: end; gap: 3px; min-height: 190px; padding: 24px 26px; border-radius: 28px; background: var(--sunken); text-align: left; cursor: pointer; transition: background-color 0.14s ease-out, scale 0.14s ease-out; }
  .own :global(.pictures) { background: var(--ink); color: var(--paper); }
  .own :global(.way svg) { margin-bottom: auto; }
  .own :global(.way b) { font-size: 1.375rem; line-height: 1.2; letter-spacing: -0.022em; }
  .own :global(.way span:not(.hidden)) { color: var(--ink-2); }
  .own :global(.pictures span:not(.hidden)) { color: #cfc8ba; }
  .own :global(.way:active) { scale: 0.985; }
  section { padding-top: 44px; }
  .head { display: flex; align-items: end; justify-content: space-between; gap: 16px; margin-bottom: 18px; }
  .head > .btn { flex: none; }
  h2 { font-size: 1.5rem; letter-spacing: -0.026em; }
  ul { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 20px; }
  .idea { position: relative; display: grid; gap: 2px; width: 100%; text-align: left; }
  .idea b { line-height: 1.3; }
  .art { display: block; aspect-ratio: 4 / 3; margin-bottom: 10px; border-radius: var(--round); overflow: hidden; transition: scale 0.42s var(--settle); }
  .idea:active .art { scale: 0.98; }
  .go { position: absolute; right: 10px; top: 10px; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 50%; background: var(--raised); opacity: 0; transform: translateX(-6px); transition: opacity 0.2s, transform 0.42s var(--settle); }
  @media (hover: hover) {
    .own :global(.way:hover) { background: var(--pressed); }
    .own :global(.pictures:hover) { background: var(--ink-hover); }
    .idea:hover .go { opacity: 1; transform: none; }
  }
  @media (max-width: 899px) {
    /* A row to swipe through, running off the edge. */
    ul { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: min(232px, 62vw); gap: 14px; margin-inline: calc(-1 * var(--gutter)); padding-inline: var(--gutter); overflow-x: auto; scroll-snap-type: x proximity; scroll-padding-inline: var(--gutter); scrollbar-width: none; }
    li { scroll-snap-align: start; }
    .own :global(.way) { min-height: 164px; }
  }
  @media (max-width: 560px) {
    .own { grid-template-columns: minmax(0, 1fr); gap: 12px; }
    .own :global(.way) { min-height: 128px; padding: 20px 22px; }
    section { padding-top: 36px; }
  }
</style>
