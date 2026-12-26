<script lang="ts">
  import { Archive, ArrowRight, Plus } from '@lucide/svelte';
  import LevelGlyph from '../components/LevelGlyph.svelte';
  import Picture from '../components/Picture.svelte';
  import QuickListen from '../components/QuickListen.svelte';
  import Wordmark from '../components/Wordmark.svelte';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import { offline } from '../lib/offline.svelte';
  import { lessonPath } from '../lib/route.svelte';
  import { SAMPLE_LESSON } from '../lib/sample';
  import { LEVELS, levelOf, type Level } from '../lib/types';

  let { missing = false }: { missing?: boolean } = $props();
  let filter = $state<Level | 'all'>('all');

  const shown = $derived(library.lessons.filter((lesson) => filter === 'all' || lesson.level === filter).sort((a, b) => b.updatedAt - a.updatedAt));
  // Your own languages first, the sample last.
  const groups = $derived(
    [...library.languages].sort((a, b) => Number(a.sample) - Number(b.sample) || a.name.localeCompare(b.name))
      .map((language) => ({ language, lessons: shown.filter((lesson) => lesson.languageId === language.id) }))
      .filter((group) => group.lessons.length),
  );

  const firstTime = $derived(library.lessons.every((lesson) => lesson.sample));

  function summary(lessonId: string) {
    const items = library.itemsOf(lessonId);
    const sounds = items.filter((item) => library.mainClip(item)).length;
    const flagged = items.filter((item) => item.flagged).length;
    if (!items.length) return 'Nothing added yet';
    return [`${items.length} ${items.length === 1 ? 'item' : 'items'}`, `${sounds} with sound`, flagged && `${flagged} difficult`].filter(Boolean).join(', ');
  }
</script>

<header class="wrap"><Wordmark /><a class="btn plain" href="#/backup"><Archive />Backup</a></header>

<main class="wrap">
  <div class="top">
    <div class="intro">
      <h1 tabindex="-1">Your lessons</h1>
      <p>Prepare some pictures, sit down with a speaker, then review what you heard.</p>
      <a class="btn main" href="#/new"><Plus />New lesson</a>
    </div>
    <QuickListen />
  </div>

  {#if missing}<p class="gone" role="status">That lesson isn’t on this device.</p>{/if}
  <div class="filters" role="group" aria-label="Show">
    <button aria-pressed={filter === 'all'} onclick={() => (filter = 'all')}>All</button>
    {#each LEVELS as level (level.id)}<button aria-pressed={filter === level.id} onclick={() => (filter = level.id)}>{level.name}</button>{/each}
  </div>

  {#each groups as { language, lessons } (language.id)}
    <section aria-labelledby="language-{language.id}">
      <h2 id="language-{language.id}">{language.name}{#if language.sample}<span>Sample</span>{/if}</h2>
      <ul>
        {#each lessons as lesson (lesson.id)}
          {const pictures = $derived(library.itemsOf(lesson.id).slice(0, 6))}
          <li>
            <a class="lesson" href={lessonPath(lesson.id, pictures.length > 1 ? 'interact' : 'prepare')}>
              <span class="about">
                <b class="words">{lesson.title}</b>
                <span>{levelOf(lesson.level).name}. {summary(lesson.id)}</span>
              </span>
              <span class="strip" aria-hidden="true">
                {#each pictures as item (item.id)}<span class="thumb"><Picture {item} /></span>{:else}<span class="thumb blank"><Plus size={26} strokeWidth={1.5} /></span>{/each}
              </span>
              <span class="go"><ArrowRight /><span>{pictures.length > 1 ? 'Open' : 'Prepare'}</span></span>
            </a>
          </li>
        {/each}
      </ul>
    </section>
  {:else}
    <div class="empty">
      {#if filter !== 'all'}<LevelGlyph level={filter} />{/if}
      <h2>{filter === 'all' ? 'No lessons yet' : `No ${levelOf(filter).name.toLowerCase()} yet`}</h2>
      <p>{filter === 'all' ? 'Start with two pictures of things you see every day.' : levelOf(filter).blurb}</p>
    </div>
  {/each}

  {#if firstTime && filter === 'all'}
    <ol class="steps">
      <li><b>1</b>Prepare. Two pictures are enough to begin.</li>
      <li><b>2</b>Interact. Listen, point and add more. Record when you’re both ready.</li>
      <li><b>3</b>Review. Hear the voice again and find the picture.</li>
    </ol>
  {/if}
  {#if !library.lesson(SAMPLE_LESSON)}<button class="btn plain sample" onclick={() => attempt(() => library.restoreSample())}>Bring back the sample lesson</button>{/if}
</main>

<footer class="wrap">
  <p>
    {#if offline.status === 'ready'}Glean is saved on this device and opens without a connection.
    {:else if offline.status === 'saving'}Saving Glean for use without a connection…
    {:else if offline.status === 'failed'}Glean couldn’t be saved for offline use. Reload while connected to try again.
    {:else}Your lessons are kept in this browser.{/if}
  </p>
  <p class="links"><a href="/animals/credits.txt" target="_blank" rel="noopener">Sample credits</a><a href="/licenses.txt" target="_blank" rel="noopener">Licenses</a></p>
</footer>

<style>
  header { display: flex; justify-content: space-between; align-items: center; padding-top: calc(14px + env(safe-area-inset-top)); }
  main { flex: 1; padding-block: clamp(20px, 5vh, 56px) 56px; display: grid; gap: clamp(28px, 5vw, 48px); align-content: start; }
  .top { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: 32px clamp(28px, 7vw, 104px); }
  .intro { display: grid; gap: 18px; align-content: start; justify-items: start; }
  .intro p { max-width: 30ch; font-size: 1.1875rem; }
  .intro .btn { margin-top: 10px; }
  .filters { display: flex; gap: clamp(20px, 4vw, 40px); border-bottom: 1px solid var(--ink); }
  .filters button { min-height: 48px; padding: 0; border: 0; border-bottom: 5px solid transparent; background: none; font-weight: 500; }
  .filters [aria-pressed='true'] { border-color: var(--ink); font-weight: 700; }
  @media (hover: hover) { .filters button:hover { border-color: var(--hair); } .filters [aria-pressed='true']:hover { border-color: var(--ink); } }
  section { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 10fr); gap: 4px clamp(12px, 2vw, 28px); }
  h2 { padding-top: 20px; font-size: 1.0625rem; font-weight: 700; line-height: 1.3; letter-spacing: -0.01em; }
  h2 span { display: block; font-weight: 400; color: var(--ink-soft); }
  .lesson { display: grid; grid-template-columns: minmax(0, 4fr) minmax(0, 6fr) auto; align-items: center; gap: 14px clamp(16px, 3vw, 36px); padding-block: 18px; text-decoration: none; }
  li + li .lesson { border-top: 1px solid var(--hair); }
  .strip { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; }
  .thumb { container-type: inline-size; aspect-ratio: 1; overflow: hidden; background: var(--shade); }
  .blank { display: grid; place-content: center; }
  .about { display: grid; gap: 4px; font-size: 0.9375rem; color: var(--ink-soft); }
  .about b { font-size: 1.625rem; font-weight: 500; line-height: 1.1; letter-spacing: -0.03em; color: var(--ink); }
  .go { display: inline-flex; flex-direction: column; align-items: center; gap: 5px; font-size: 0.875rem; font-weight: 500; }
  .go :global(svg) { width: 48px; height: 48px; padding: 14px; border-radius: 50%; background: var(--ink); color: var(--paper); }
  .lesson:hover .go :global(svg) { background: var(--ink-lift); }
  .empty { display: grid; gap: 10px; justify-items: start; padding-block: 20px; }
  .empty h2 { padding: 0; font-size: 1.625rem; font-weight: 500; }
  .steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px clamp(16px, 3vw, 36px); }
  .steps li { padding-top: 8px; border-top: 1px solid var(--ink); }
  .steps b { display: block; margin-bottom: 4px; }
  .sample { justify-self: start; text-decoration: underline; text-underline-offset: 0.22em; }
  .gone { padding: 12px 0; border-block: 1.5px solid var(--ink); }
  footer { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 24px; padding-block: 16px calc(20px + env(safe-area-inset-bottom)); color: var(--ink-soft); font-size: 0.9375rem; }
  .links { display: flex; gap: 20px; }
  footer p, footer a { padding-block: 6px; }
  @media (max-width: 760px) {
    .top, section { grid-template-columns: minmax(0, 1fr); }
    .steps { grid-template-columns: minmax(0, 1fr); gap: 14px; }
    .intro { gap: 12px; }
    h2 { padding-top: 0; }
    .lesson { grid-template-columns: minmax(0, 1fr) auto; }
    .strip { grid-column: 1 / -1; order: 3; }
  }
</style>
