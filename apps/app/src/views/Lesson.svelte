<script lang="ts">
  import { ArrowLeft } from '@lucide/svelte';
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
        <a class="btn icon" href="#/" aria-label="All lessons"><ArrowLeft /></a>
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
  .lesson { flex: 1; display: flex; flex-direction: column; min-height: 100dvh; }
  header { padding-top: env(safe-area-inset-top); }
  .bar { display: grid; grid-template-columns: auto minmax(0, 1fr) min(47%, 440px); align-items: center; gap: 4px 14px; padding-block: 12px 10px; }
  h1 { font-size: 1.375rem; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .name p { font-size: 0.9375rem; line-height: 1.3; color: var(--ink-soft); }
  /* Three stations on one tuning scale. */
  nav { position: relative; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); padding-bottom: 6px; }
  nav::after { content: ''; position: absolute; inset: auto 0 2px; height: 11px; background: repeating-linear-gradient(90deg, var(--ink) 0 2px, transparent 2px 8px); pointer-events: none; }
  nav a { position: relative; display: grid; justify-items: center; align-content: start; min-height: 48px; padding-top: 6px; text-decoration: none; font-weight: 500; }
  nav a[aria-current] { font-weight: 700; }
  nav a::after { content: ''; position: absolute; z-index: 1; bottom: -6px; width: 10px; height: 21px; background: var(--ink); box-shadow: 0 0 0 5px var(--paper); opacity: 0; }
  nav a[aria-current]::after { opacity: 1; }
  @media (hover: hover) { nav a:hover { text-decoration: underline; text-underline-offset: 0.22em; text-decoration-thickness: 1px; } nav a[aria-current]:hover { text-decoration: none; } }
  @media (max-width: 640px) { .bar { grid-template-columns: auto minmax(0, 1fr); padding-block: 8px 6px; } nav { grid-column: 1 / -1; margin-top: 2px; } }
</style>
