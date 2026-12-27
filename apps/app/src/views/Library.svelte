<script lang="ts" module>
  /** How far down each search had been opened, so going back lands in the same place. */
  const depth = new Map<string, number>();
</script>

<script lang="ts">
  import { Search, X } from '@lucide/svelte';
  import { onDestroy, untrack } from 'svelte';
  import Blank from '../components/Blank.svelte';
  import Bookmark from '../components/Bookmark.svelte';
  import Glyph from '../components/Glyph.svelte';
  import Hear from '../components/Hear.svelte';
  import ItemSheet from '../components/ItemSheet.svelte';
  import Languages from '../components/Languages.svelte';
  import Pick from '../components/Pick.svelte';
  import Thumb from '../components/Thumb.svelte';
  import { clock } from '../lib/files';
  import { library } from '../lib/library.svelte';
  import { filters, find, SHOWS, type Show } from '../lib/pool';
  import { plan } from '../lib/practice';
  import { lessonPath, libraryPath, router } from '../lib/route.svelte';
  import { fold } from '../lib/search';
  import { isChecked, LEVELS, type Language } from '../lib/types';

  let { language }: { language: Language } = $props();
  const query = $derived(router.query);
  const at = $derived(filters(language.id, query));
  const show = $derived((SHOWS.find((entry) => entry.id === at.show)?.id ?? '') as Show);
  const lessons = $derived(library.lessonsOf(language.id));
  const kinds = $derived(LEVELS.filter((level) => lessons.some((lesson) => lesson.level === level.id)));

  const searched = $derived(at.q ?? '');
  let typed = $state(untrack(() => searched));
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Follows the address when it's changed some other way, and otherwise leaves the box to whoever is typing in it.
  $effect.pre(() => {
    if (searched !== untrack(() => typed.trim())) typed = searched;
  });
  /** Whatever was being typed counts too, even if the search for it hasn't run yet. */
  function narrow(change: Record<string, string>) {
    clearTimeout(timer);
    router.refine(libraryPath({ ...at, q: typed.trim(), ...change }));
  }
  function search(text: string) {
    typed = text;
    clearTimeout(timer);
    timer = setTimeout(() => narrow({}), 120);
  }
  onDestroy(() => clearTimeout(timer));

  const items = $derived(find(language.id, query));
  const heard = $derived(library.heard(items).length);
  const recall = $derived(plan(items));
  const paired = $derived(recall.due + recall.fresh > 0 || recall.next !== null);
  const narrowed = $derived(!!(at.q || at.show || at.level || at.lesson));

  const STEP = 60;
  let limit = $derived(depth.get(query.toString()) ?? STEP);
  const more = (node: Element) => {
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      limit += STEP;
      depth.set(router.query.toString(), limit);
    }, { rootMargin: '900px' });
    watch.observe(node);
    return () => watch.disconnect();
  };

  // Long recordings aren't words, but what's said in them can still be found.
  const lines = $derived.by(() => {
    const wanted = fold(at.q ?? '').trim();
    if (wanted.length < 2 || at.show) return [];
    return lessons.flatMap((lesson) => library.tellingsOf(lesson.id).flatMap((telling) => (telling.lines ?? []).filter((line) => fold(line.text).includes(wanted)).map((line) => ({ lesson, telling, line })))).slice(0, 20);
  });
  let editing = $state<string | null>(null);
</script>

<main class="wrap">
  <div class="title"><h1 tabindex="-1">Library</h1><Languages {language} small /></div>

  <div class="tools">
    <label class="search"><Search size={20} /><input type="search" value={typed} oninput={(event) => search(event.currentTarget.value)} placeholder="Find a word or a phrase" aria-label="Search" autocomplete="off" />
      {#if typed}<button class="round small" aria-label="Clear search" onclick={() => narrow({ q: '' })}><X /></button>{/if}
    </label>
    <div class="shows" role="group" aria-label="Show">
      {#each SHOWS as entry (entry.id)}<button class={['btn', 'small', { picked: show === entry.id }]} aria-pressed={show === entry.id} onclick={() => narrow({ show: entry.id })}>{entry.label}</button>{/each}
    </div>
    <div class="picks">
      {#if kinds.length > 1}<Pick label="Kind" value={at.level ?? ''} on={!!at.level} options={[{ value: '', label: 'All kinds' }, ...kinds.map((level) => ({ value: level.id as string, label: level.name }))]} onchange={(level) => narrow({ level })} />{/if}
      {#if lessons.length > 1}<Pick label="Lesson" value={at.lesson ?? ''} on={!!at.lesson} options={[{ value: '', label: 'All lessons' }, ...lessons.map((lesson) => ({ value: lesson.id, label: lesson.title }))]} onchange={(lesson) => narrow({ lesson })} />{/if}
      <p class="soft nums count" role="status">{items.length.toLocaleString()} <span class="unit">{items.length === 1 ? 'item' : 'items'}</span></p>
    </div>
  </div>

  {#if heard || paired}
    <div class="practice" role="toolbar" aria-label="Practice these">
      <p class={{ none: !heard }}><b class="nums">{heard.toLocaleString()}</b> recorded</p>
      {#each [['practice', 'Recall'], ['review', 'Review'], ['quiz', 'Quiz'], ['compare', 'Compare'], ['listen', 'Listen']] as const as [activity, name] (activity)}
        {const ready = $derived(activity === 'practice' ? paired : heard > (activity === 'compare' ? 1 : 0))}
        <svelte:element this={ready ? 'a' : 'span'} class={['way', { idle: !ready }]} href={ready ? libraryPath(at, activity) : undefined} role={ready ? undefined : 'link'} aria-disabled={ready ? undefined : 'true'}><Glyph name={activity} size={24} /><span>{name}</span></svelte:element>
      {/each}
    </div>
  {/if}

  {#if items.length}
    <ul>
      {#each items.slice(0, limit) as item (item.id)}
        {const cue = $derived(library.cueOf(item))}
        <li>
          <button class="open" onclick={() => (editing = item.id)} aria-label="Open {cue || item.expression || 'Untitled'}">
            <Thumb {item} keep />
            <span class="words">
              {#if item.expression}<span class="said" dir="auto">{item.expression}{#if isChecked(item)}<span class="checked"><Glyph name="check" size={13} /></span>{/if}</span>{/if}
              {#if cue}<span class={{ cue: item.expression }} dir="auto">{cue}</span>{/if}
              <span class="from">{library.lesson(item.lessonId)?.title}{library.passOf(item) ? `, ${library.passOf(item)}` : ''}</span>
            </span>
          </button>
          <Bookmark {item} />
          <Hear clip={library.mainClip(item)} name={cue || item.expression} />
        </li>
      {/each}
    </ul>
    {#if items.length > limit}<div class="more" {@attach more}></div>{/if}
  {:else if narrowed}
    <Blank title="Nothing matches">
      {show === 'bookmarked' ? 'Bookmark a word in any lesson to see it here.' : 'Try a shorter search.'}
      {#snippet actions()}<button class="btn" onclick={() => narrow({ q: '', show: '', level: '', lesson: '' })}>Show everything</button>{/snippet}
    </Blank>
  {:else}
    <Blank title="Your library is empty">
      Add a lesson to start practicing.
      {#snippet actions()}<a class="btn primary" href="#/new">Start a lesson</a>{/snippet}
    </Blank>
  {/if}

  {#if lines.length}
    <section aria-labelledby="stories">
      <h2 id="stories">In stories</h2>
      {#each lines as { lesson, telling, line } (line.id)}
        <a href={lessonPath(lesson.id, undefined, { line: line.id, telling: telling.id })}><span class="said" dir="auto">{line.text}</span><span class="soft small">{lesson.title}{line.at === null ? '' : `, ${clock(line.at)}`}</span></a>
      {/each}
    </section>
  {/if}
</main>

{#if editing}<ItemSheet bind:id={editing} among={items} onclose={() => (editing = null)} />{/if}

<style>
  main { flex: 1; display: flex; flex-direction: column; gap: 20px; padding-block: clamp(20px, var(--short) * 0.04, 40px) 130px; }
  .title { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
  .tools { display: grid; gap: 12px; }
  .search { position: relative; display: block; }
  .search > :global(svg) { position: absolute; left: 22px; top: 18px; color: var(--ink-2); pointer-events: none; }
  .search input { min-height: 56px; padding: 8px 60px 8px 54px; border-radius: 28px; font-size: 1.0625rem; }
  .search button { position: absolute; right: 8px; top: 8px; }
  .shows { display: flex; gap: 8px; margin-inline: calc(-1 * var(--gutter)); padding: 2px var(--gutter); overflow-x: auto; scrollbar-width: none; }
  .shows > * { flex: none; }
  .picked { background: var(--ink); color: var(--paper); }
  .picks { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .count { margin-left: auto; }
  ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(400px, 100%), 1fr)); gap: 4px 40px; }
  li { display: flex; align-items: center; gap: 2px; content-visibility: auto; contain-intrinsic-size: auto 88px; }
  @media (forced-colors: active) { li > :global(button) { outline-offset: -2px; } }
  .open { flex: 1; display: flex; align-items: center; gap: 16px; padding-block: 8px; border-radius: 16px; text-align: left; }
  .open:active :global(.thumb) { scale: 0.96; }
  .words { display: grid; line-height: 1.3; overflow-wrap: anywhere; }
  .words .said { font-size: 1.25rem; line-height: 1.22; }
  .words > * { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
  .cue { font-size: 0.9375rem; }
  .from { font-size: 0.875rem; color: var(--ink-2); }
  .checked { display: inline-block; margin-left: 6px; color: var(--teal); }
  .more { height: 1px; }
  section { display: grid; gap: 6px; padding-top: 16px; }
  section a { display: grid; gap: 2px; padding: 12px 0; text-decoration: none; }
  section .said { font-size: 1.1875rem; font-weight: 400; line-height: 1.45; }
  .practice { position: fixed; z-index: 5; inset: auto auto calc(max(24px, env(safe-area-inset-bottom))) 50%; translate: -50%; display: flex; align-items: center; gap: 4px; max-width: calc(100vw - 20px); padding: 8px; border-radius: 34px; background: var(--ink); color: var(--paper); box-shadow: 0 20px 48px -18px rgb(28 26 24 / 0.6); animation: rise 0.56s var(--settle); }
  .practice p { padding: 0 14px 0 18px; white-space: nowrap; }
  .practice .none { display: none; }
  .way { display: flex; align-items: center; gap: 9px; min-height: 52px; padding: 0 18px 0 14px; border-radius: 26px; font-weight: 550; text-decoration: none; transition: background-color 0.14s ease-out, opacity 0.14s ease-out; }
  .idle { opacity: 0.45; }
  @media (hover: hover) { a.way:hover { background: var(--ink-hover); } section a:hover .said { text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 0.2em; } }
  @media (max-width: 860px) { .practice p { display: none; } }
  @media (max-width: 480px) { .unit { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); } }
  @media (max-width: 699px) {
    main { gap: 16px; padding-bottom: 120px; }
    .practice { position: sticky; inset: max(8px, env(safe-area-inset-top)) auto auto; translate: none; justify-content: space-around; gap: 0; max-width: none; margin-inline: -6px; padding: 5px; border-radius: 26px; box-shadow: 0 0 0 6px var(--paper); }
    .way { flex: 1; flex-direction: column; justify-content: center; gap: 2px; min-height: 58px; padding: 0; border-radius: 21px; font-size: min(0.8125rem, 3.7vw); line-height: 1.2; }
    .open :global(.thumb) { --size: 64px !important; }
    .open { gap: 14px; }
  }
</style>
