<script lang="ts">
  import { Archive, ArrowRight, Plus } from '@lucide/svelte';
  import Picture from '../components/Picture.svelte';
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

  function summary(lessonId: string) {
    const items = library.itemsOf(lessonId);
    const sounds = items.filter((item) => library.mainClip(item)).length;
    const flagged = items.filter((item) => item.flagged).length;
    if (!items.length) return 'Nothing added yet';
    return [`${items.length} ${items.length === 1 ? 'item' : 'items'}`, `${sounds} with sound`, flagged && `${flagged} difficult`].filter(Boolean).join(', ');
  }
</script>

<header>
  <div class="wrap">
    <div class="top"><Wordmark /><a class="btn plain" href="#/backup"><Archive size={20} />Backup</a></div>
    <div class="intro">
      <div>
        <h1 tabindex="-1">Your lessons</h1>
        <p>Prepare some pictures, sit down with a speaker, then review what you heard.</p>
      </div>
      <a class="btn main" href="#/new"><Plus size={21} />New lesson</a>
    </div>
  </div>
</header>

<main class="wrap">
  {#if missing}<p class="gone" role="status">That lesson isn’t on this device.</p>{/if}
  <div class="filters" role="group" aria-label="Show">
    <button class="btn plain" aria-pressed={filter === 'all'} onclick={() => (filter = 'all')}>All</button>
    {#each LEVELS as level (level.id)}<button class="btn plain" aria-pressed={filter === level.id} onclick={() => (filter = level.id)}>{level.name}</button>{/each}
  </div>

  {#each groups as { language, lessons } (language.id)}
    <section aria-labelledby="language-{language.id}">
      <h2 id="language-{language.id}">{language.name}{#if language.sample}<span class="tag">Sample</span>{/if}</h2>
      <ul>
        {#each lessons as lesson (lesson.id)}
          {const pictures = $derived(library.itemsOf(lesson.id).slice(0, 6))}
          <li>
            <a class="lesson" href={lessonPath(lesson.id, pictures.length > 1 ? 'interact' : 'prepare')}>
              <span class="strip" aria-hidden="true">
                {#each pictures as item (item.id)}<span class="thumb"><Picture {item} /></span>{:else}<span class="thumb blank"><Plus size={28} /></span>{/each}
              </span>
              <span class="about">
                <b class="words">{lesson.title}</b>
                <span>{levelOf(lesson.level).name}. {summary(lesson.id)}</span>
              </span>
              <span class="go">{pictures.length > 1 ? 'Open' : 'Prepare'}<ArrowRight size={20} /></span>
            </a>
          </li>
        {/each}
      </ul>
    </section>
  {:else}
    <div class="empty">
      <h2>{filter === 'all' ? 'No lessons yet' : `No ${levelOf(filter).name.toLowerCase()} yet`}</h2>
      <p>{filter === 'all' ? 'Start with two pictures of things you see every day.' : levelOf(filter).blurb}</p>
      <a class="btn" href="#/new"><Plus size={20} />New lesson</a>
    </div>
  {/each}

  {#if !library.lesson(SAMPLE_LESSON)}<button class="btn plain sample" onclick={() => attempt(() => library.restoreSample())}>Bring back the sample lesson</button>{/if}
</main>

<footer class="wrap">
  <p>
    {#if offline.status === 'ready'}Glean is saved on this device and opens without a connection.
    {:else if offline.status === 'saving'}Saving Glean for use without a connection…
    {:else if offline.status === 'failed'}Glean couldn’t be saved for offline use. Reload while connected to try again.
    {:else}Your lessons are kept in this browser.{/if}
  </p>
  <a href="/animals/credits.txt" target="_blank" rel="noopener">Sample credits</a>
</footer>

<style>
  header { background: var(--lilac); padding-top: env(safe-area-inset-top); }
  .top { display: flex; justify-content: space-between; align-items: center; padding-block: 12px; }
  .intro { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: end; gap: 20px; padding-block: clamp(20px, 5vw, 56px) clamp(24px, 4vw, 44px); }
  .intro p { max-width: 44ch; margin-top: 8px; font-size: 1.125rem; }
  main { flex: 1; padding-block: 24px 48px; display: grid; gap: 36px; align-content: start; }
  .filters { display: flex; flex-wrap: wrap; gap: 4px; margin-left: -4px; }
  h2 { margin-bottom: 12px; }
  .tag { display: inline-block; margin-left: 10px; padding: 3px 10px; border-radius: 99px; background: var(--lilac-pale); font: 600 0.9375rem/1.4 'Figtree Variable', sans-serif; letter-spacing: 0; vertical-align: 3px; }
  .lesson { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr) auto; align-items: center; gap: 12px 28px; padding-block: 16px; border-top: 2px solid var(--leaf); text-decoration: none; }
  li:last-child .lesson { border-bottom: 2px solid var(--leaf); }
  .strip { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; }
  .thumb { container-type: inline-size; aspect-ratio: 1; overflow: hidden; border-radius: 3px; background: var(--lilac-pale); }
  .blank { display: grid; place-content: center; }
  .about { display: grid; }
  .about b { font-size: 1.35rem; line-height: 1.35; }
  .go { display: inline-flex; align-items: center; gap: 8px; min-height: 48px; font-weight: 650; }
  .go :global(svg) { transition: translate 0.2s; }
  .lesson:hover .go :global(svg) { translate: 5px 0; }
  .empty { display: grid; gap: 12px; justify-items: start; padding: clamp(24px, 5vw, 48px); background: var(--lilac-pale); border-radius: 18px; }
  .empty h2 { margin: 0; }
  .sample { justify-self: start; }
  .gone { padding: 14px 18px; background: var(--lilac-pale); border-radius: var(--radius); }
  footer { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px 24px; padding-block: 20px calc(24px + env(safe-area-inset-bottom)); color: var(--ink-soft); font-size: 0.9375rem; }
  footer a { padding-block: 8px; }
  @media (max-width: 760px) { .lesson { grid-template-columns: minmax(0, 1fr) auto; } .strip { grid-column: 1 / -1; } }
</style>
