<script lang="ts">
  import Again from '../components/Again.svelte';
  import Blank from '../components/Blank.svelte';
  import Choose from '../components/Choose.svelte';
  import Glyph from '../components/Glyph.svelte';
  import Languages from '../components/Languages.svelte';
  import LessonCard from '../components/LessonCard.svelte';
  import Recall from '../components/Recall.svelte';
  import Rescue from '../components/Rescue.svelte';
  import Start from '../components/Start.svelte';
  import SyncCopies from '../components/SyncCopies.svelte';
  import { library } from '../lib/library.svelte';
  import { prefs } from '../lib/prefs.svelte';
  import { libraryPath } from '../lib/route.svelte';
  import { LEVELS, levelOf, type Language, type Level } from '../lib/types';

  let { language }: { language: Language } = $props();
  let level = $state<Level | 'all'>('all');
  const lessons = $derived(library.lessonsOf(language.id));
  const last = $derived(lessons.find((lesson) => lesson.id === prefs.current.opened[language.id]) ?? lessons[0]);
  const shown = $derived(lessons.filter((lesson) => level === 'all' || lesson.level === level));
  const kinds = $derived(LEVELS.filter((entry) => lessons.some((lesson) => lesson.level === entry.id)));
  const flagged = $derived(lessons.flatMap((lesson) => library.itemsOf(lesson.id).filter((item) => item.flagged && item.kind !== 'telling')));
  const ready = $derived(library.heard(flagged).length);
</script>

<main class="wrap">
  <h1 tabindex="-1"><Languages {language} /></h1>
  <Rescue />
  <SyncCopies />
  {#if last}
    <Recall {language} />
    <div class="lead">
      {#key last.id}<Again lesson={last} />{/key}
      <section class={['marked', { none: !flagged.length }]} aria-labelledby="marked">
        {#if flagged.length}
          <a class="all" href={libraryPath({ show: 'bookmarked' })}><span class="many nums">{flagged.length}</span><h2 id="marked">{flagged.length === 1 ? 'bookmark' : 'bookmarks'}</h2></a>
          {#if ready}
            <div class="go">
              {#each [['quiz', 'Quiz'], ['review', 'Review'], ['listen', 'Listen']] as const as [activity, name] (activity)}
                <a href={libraryPath({ show: 'bookmarked' }, activity)}><span><Glyph name={activity} size={26} /></span>{name}</a>
              {/each}
            </div>
          {:else}<a class="btn" href={libraryPath({ show: 'bookmarked' }, 'record')}>Record {flagged.length === 1 ? 'it' : 'them'}</a>{/if}
        {:else}
          <svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true"><path d="M6.5 4.2h11a1.3 1.3 0 0 1 1.3 1.3v14.1a.9.9 0 0 1-1.42.73L12 16.4l-5.38 3.93a.9.9 0 0 1-1.42-.73V5.5a1.3 1.3 0 0 1 1.3-1.3Z" /></svg>
          <h2 id="marked">Nothing bookmarked</h2>
          <p>Bookmark words from any lesson to practice them together.</p>
        {/if}
      </section>
    </div>

    <section class="lessons" aria-labelledby="lessons">
      <div class="head">
        <h2 id="lessons">Lessons</h2>
        {#if kinds.length > 1}<Choose label="Show" value={level} options={[{ value: 'all', label: 'All' }, ...kinds.map((entry) => ({ value: entry.id, label: entry.name }))]} onchange={(value) => (level = value)} />{/if}
      </div>
      {#if shown.length}<ul>{#each shown as lesson, n (lesson.id)}<li><LessonCard {lesson} {n} /></li>{/each}</ul>
      {:else if level !== 'all'}<Blank title="No {levelOf(level).name.toLowerCase()} yet">{levelOf(level).blurb}</Blank>{/if}
    </section>
  {:else}
    <p class="start">Where would you like to start?</p>
    <Start {language} />
  {/if}
</main>

<style>
  main { display: grid; gap: 28px; align-content: start; padding-block: clamp(20px, var(--short) * 0.04, 40px) 80px; }
  h1 { font-size: clamp(2.5rem, 1.6rem + 4.2vw, 4.5rem); line-height: 1; letter-spacing: -0.044em; }
  .lead { display: grid; grid-template-columns: minmax(0, 1fr) clamp(248px, 25%, 296px); gap: 20px; }
  .marked { display: flex; flex-direction: column; justify-content: space-between; gap: 24px; padding: 26px; border-radius: 28px; background: var(--gold); }
  .none { justify-content: flex-end; gap: 6px; background: var(--sunken); }
  .none p { color: var(--ink-2); }
  .none svg { margin: -2px 0 auto -8px; fill: var(--gold); }
  .all { display: grid; text-decoration: none; }
  .many { font-size: 5.5rem; font-weight: 600; line-height: 0.9; letter-spacing: -0.06em; margin-left: -0.02em; }
  .marked h2 { max-width: 12ch; }
  .none h2 { max-width: none; }
  .go { display: flex; justify-content: space-between; }
  .go a { display: grid; justify-items: center; gap: 7px; font-size: min(0.9375rem, 20px); font-weight: 550; text-decoration: none; }
  .go span { display: grid; place-items: center; width: 58px; height: 58px; border-radius: 50%; background: var(--ink); color: var(--gold); transition: scale 0.14s ease-out; }
  .go a:active span { scale: 0.95; }
  .marked .btn { background: var(--ink); color: var(--paper); }
  .lessons { padding-top: 20px; }
  .head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 20px; }
  .head h2 { font-size: 1.5rem; letter-spacing: -0.026em; }
  ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr)); gap: 32px 20px; }
  .start { margin-top: -14px; font-size: 1.25rem; color: var(--ink-2); }
  @media (hover: hover) { .go a:hover span { background: var(--ink-hover); } }
  @media (max-width: 900px) {
    .lead { grid-template-columns: minmax(0, 1fr); }
    .marked:not(.none) { flex-direction: row; align-items: center; }
    .all { grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 14px; }
    .many { font-size: 4rem; }
    .go { gap: 20px; }
  }
  @media (max-width: 699px) {
    main { gap: 18px; padding-bottom: 120px; }
    /* The picture gives way to what's above it, so the way in still shows. */
    main:has(> :global(a.recall)) .lead { --over: 106px; }
    .marked { padding: 22px; }
    .marked:not(.none) { flex-direction: column; align-items: stretch; gap: 18px; }
    .go { justify-content: space-around; }
    ul { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px 14px; }
    ul :global(.cover) { border-radius: 16px; }
  }
</style>
