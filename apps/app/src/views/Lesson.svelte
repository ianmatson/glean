<script lang="ts">
  import { ChevronLeft } from '@lucide/svelte';
  import { library } from '../lib/library.svelte';
  import { lessonPath, type Stage } from '../lib/route.svelte';
  import type { Lesson } from '../lib/types';
  import Interact from './Interact.svelte';
  import Prepare from './Prepare.svelte';
  import Review from './Review.svelte';

  let { lesson, stage }: { lesson: Lesson; stage: Stage } = $props();
  let pictures = $state(false); // hides everything but the table
  const stages: [Stage, string][] = [['prepare', 'Prepare'], ['interact', 'Interact'], ['review', 'Review']];
</script>

<div class="lesson {stage}">
  {#if !(pictures && stage === 'interact')}
    <header>
      <div class="wrap bar">
        <a class="btn plain back" href="#/" aria-label="All lessons"><ChevronLeft size={24} /></a>
        <div class="name"><h1 class="words" tabindex="-1">{lesson.title}</h1><p>{library.language(lesson.languageId)?.name}</p></div>
        <nav aria-label="Lesson">
          {#each stages as [id, name] (id)}<a href={lessonPath(lesson.id, id)} aria-current={stage === id ? 'page' : undefined}>{name}</a>{/each}
        </nav>
      </div>
    </header>
  {/if}
  {#if stage === 'prepare'}<Prepare {lesson} />{:else if stage === 'interact'}<Interact {lesson} bind:pictures />{:else}<Review {lesson} />{/if}
</div>

<style>
  .lesson { flex: 1; display: flex; flex-direction: column; min-height: 100dvh; --edge: var(--leaf); }
  .interact { background: var(--lilac); }
  .review { background: var(--leaf); color: #fff; --edge: #fff; --focus: var(--sprout); }
  header { padding-top: env(safe-area-inset-top); }
  .prepare header { border-bottom: 1px solid var(--lilac-line); }
  .bar { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 4px 8px; padding-block: 10px; }
  .back { width: 48px; padding: 0; margin-left: -12px; color: inherit; }
  h1 { font-size: 1.25rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .name p { font-size: 0.9375rem; line-height: 1.3; opacity: 0.85; }
  nav { display: flex; }
  nav a { display: grid; place-content: center; min-height: 48px; padding: 0 clamp(14px, 2vw, 24px); font-weight: 650; text-decoration: none; border-bottom: 4px solid transparent; }
  nav a[aria-current] { border-color: var(--edge); }
  @media (hover: hover) { nav a:hover { border-color: color-mix(in srgb, var(--edge) 40%, transparent); } nav a[aria-current]:hover { border-color: var(--edge); } }
  @media (max-width: 640px) { .bar { grid-template-columns: auto minmax(0, 1fr); padding-block: 6px 0; } nav { grid-column: 1 / -1; } nav a { flex: 1; } }
</style>
