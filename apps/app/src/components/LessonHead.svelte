<script lang="ts">
  import { ArrowLeft, Download, Ellipsis, Trash2 } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import { library } from '../lib/library.svelte';
  import { grow } from '../lib/grow';
  import { attempt, discard, notice } from '../lib/notice.svelte';
  import { router } from '../lib/route.svelte';
  import { saveBackup } from '../lib/save';
  import { levelOf, type Lesson } from '../lib/types';
  import Menu from './Menu.svelte';

  let { lesson, menu }: { lesson: Lesson; menu?: Snippet<[() => void]> } = $props();
  const language = $derived(library.language(lesson.languageId));

  function rename(input: HTMLTextAreaElement) {
    const title = input.value.replace(/\s+/g, ' ').trim();
    if (title && title !== lesson.title) void attempt(() => library.updateLesson(lesson.id, () => ({ title })));
    input.value = title || lesson.title;
  }

  function remove() {
    void discard(`${lesson.title} was deleted.`, () => library.deleteLesson(lesson.id));
    router.leave('#/');
  }
</script>

<header>
  <div class="bar">
    <button class="round filled" aria-label="Back to lessons" onclick={() => router.leave('#/')}><ArrowLeft /></button>
    <Menu class="round filled" aria-label="More">
      {#snippet trigger()}<Ellipsis />{/snippet}
      {#snippet children(close)}
        {@render menu?.(close)}
        <button role="menuitem" onclick={() => { close(); void attempt(async () => notice.show(`Saved as ${await saveBackup(lesson.id)}.`)); }}><Download />Save this lesson as a file</button>
        <button role="menuitem" onclick={() => { close(); remove(); }}><Trash2 />Delete lesson</button>
      {/snippet}
    </Menu>
  </div>
  <h1 class="hidden" tabindex="-1">{lesson.title}</h1>
  <textarea class="title" {@attach grow(lesson.title)} value={lesson.title} rows="1" maxlength="100" aria-label="Lesson name" dir="auto" onchange={(event) => rename(event.currentTarget)} onkeydown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }}></textarea>
  <p class="soft">{levelOf(lesson.level).name}{language ? ` in ${language.name}` : ''}{lesson.sample ? '. Sample' : ''}</p>
</header>

<style>
  .bar { display: flex; justify-content: space-between; margin-bottom: clamp(16px, var(--short) * 0.03, 32px); }
  .title { width: calc(100% + 28px); min-height: 0; margin: -6px -14px; padding: 6px 14px 10px; background: transparent; box-shadow: none; font-size: clamp(2.25rem, 1.5rem + 3.2vw, 3.75rem); font-weight: 600; line-height: 1.02; letter-spacing: -0.042em; resize: none; field-sizing: content; overflow: hidden; text-wrap: balance; }
  .title:focus-visible { background: var(--raised); }
  header > p { margin-top: 4px; font-size: 1.125rem; }
  @media (hover: hover) { .title:hover:not(:focus-visible) { background: rgb(28 26 24 / 0.04); box-shadow: none; } }
</style>
