<script lang="ts">
  import { library } from '../lib/library.svelte';
  import { about } from '../lib/next';
  import { lessonPath } from '../lib/route.svelte';
  import { levelOf, type Lesson } from '../lib/types';
  import Cover from './Cover.svelte';

  let { lesson, n = 0 }: { lesson: Lesson; n?: number } = $props();
  const flagged = $derived(library.progress(lesson.id).flagged);
</script>

<a class="rise" style:--n={Math.min(n, 9)} href={lessonPath(lesson.id)}>
  <span class="cover"><Cover {lesson} />{#if flagged}<span class="flag nums"><span class="hidden">Bookmarked: </span>{flagged}</span>{/if}</span>
  <b dir="auto">{lesson.title}</b>
  <span class="soft small">{levelOf(lesson.level).one}. {about(lesson)}</span>
</a>

<style>
  a { display: grid; gap: 1px; align-content: start; text-decoration: none; }
  .cover { position: relative; display: block; aspect-ratio: 4 / 3; margin-bottom: 12px; border-radius: 20px; transition: scale 0.42s var(--settle); }
  a:active .cover { scale: 0.985; }
  .cover :global(img) { transition: scale 0.7s var(--settle); }
  b { font-size: 1.1875rem; line-height: 1.25; letter-spacing: -0.018em; overflow-wrap: anywhere; }
  .flag { position: absolute; right: 12px; top: 12px; display: grid; place-content: center; min-width: 32px; height: 32px; padding-inline: 8px; border-radius: 16px; background: var(--gold); font-size: 0.9375rem; font-weight: 600; box-shadow: 0 0 0 3px var(--paper); }
  @media (hover: hover) { a:hover .cover :global(img) { scale: 1.03; } a:hover b { text-decoration: underline; text-decoration-thickness: 1.5px; text-underline-offset: 0.18em; } }
</style>
