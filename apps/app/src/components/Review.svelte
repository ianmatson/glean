<script lang="ts">
  import { ArrowDown, ArrowLeft, ArrowUp, NotebookPen, X } from '@lucide/svelte';
  import { tick, untrack } from 'svelte';
  import { account } from '../lib/account.svelte';
  import { discardDraft, saveDraft } from '../lib/assistant';
  import { many } from '../lib/before';
  import { languagesInOrder } from '../lib/current.svelte';
  import { overlaps, type Draft, type DraftEntry } from '../lib/draft';
  import { grow } from '../lib/grow';
  import { library } from '../lib/library.svelte';
  import { notice } from '../lib/notice.svelte';
  import { forgetReview, keepReview, reviewOf, type Review, type Row } from '../lib/reviewing';
  import { lessonPath, router } from '../lib/route.svelte';
  import Choose from './Choose.svelte';
  import Pick from './Pick.svelte';
  import Sheet from './Sheet.svelte';

  /** Everything a chat app suggested, to change, reorder or leave out before any of it is kept. */
  let { draft, saving = $bindable(), ongone }: { draft: Draft; saving: boolean; ongone: () => void } = $props();
  const same = (one: string, other: string) => one.trim().toLocaleLowerCase() === other.trim().toLocaleLowerCase();
  /** The sample's language can be removed along with everything in it, so it's only offered to someone already working there. */
  const languages = $derived(languagesInOrder().filter((language) => !language.sample || library.lessonsOf(language.id).some((lesson) => !lesson.sample)));

  const fresh = (): Review => ({
    title: draft.title, level: draft.level,
    language: languages.find(({ name }) => same(name, draft.language))?.id ?? '', name: draft.language,
    rows: draft.entries.map(({ cue, expression, note }, key) => ({ key, cue, expression, note, kept: true })),
  });
  const review = $state(untrack(() => reviewOf(draft) ?? fresh()));
  let first = true;
  $effect(() => {
    const now = $state.snapshot(review);
    if (!first) keepReview(draft, now);
    first = false;
  });

  /** One of theirs, whether it was picked or its name was typed again. */
  const language = $derived(languages.find(({ id }) => id === review.language) ?? languages.find(({ name, sample }) => !sample && same(name, review.name)));
  const picked = $derived(languages.some(({ id }) => id === review.language) ? review.language : '');
  const kept = $derived(review.rows.filter((row) => row.kept));
  const lessons = $derived(new Set(language ? library.lessonsOf(language.id).map(({ id }) => id) : []));
  const theirs = $derived(lessons.size ? library.items.filter((item) => lessons.has(item.lessonId)) : []);
  /** What's left out can't repeat anything. */
  const repeats = $derived.by(() => {
    const found = overlaps(kept, theirs);
    return new Set(kept.filter((_, i) => found[i]).map((row) => row.key));
  });
  const steps = $derived(review.level === 'routines');
  const into = $derived(language?.name ?? review.name.trim());
  const day = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' });

  let problem = $state('');
  let noting = $state<number[]>([]);
  let said = $state('');
  let discarding = $state(false);
  let doing = $state(false);
  let stuck = $state('');
  let list = $state<HTMLElement>();
  let page = $state<HTMLElement>();
  const inRow = (key: number, what: string) => list?.querySelector<HTMLElement>(`[data-row="${key}"] ${what}`);

  async function toggle(row: Row) {
    row.kept = !row.kept;
    problem = '';
    await tick();
    inRow(row.key, '.toggle')?.focus();
  }
  async function note(row: Row) {
    noting.push(row.key);
    await tick();
    inRow(row.key, '.note')?.focus();
  }
  function skip() {
    const { size } = repeats;
    for (const row of review.rows) if (repeats.has(row.key)) row.kept = false;
    said = `${many(size, 'item')} left out`;
    page?.querySelector<HTMLElement>('#items')?.focus();
  }

  /** The next one that's coming along, on that side. */
  function beside(index: number, by: -1 | 1) {
    for (let i = index + by; review.rows[i]; i += by) if (review.rows[i]!.kept) return i;
    return -1;
  }
  async function move(row: Row, by: -1 | 1) {
    const from = review.rows.indexOf(row);
    const to = beside(from, by);
    if (to < 0) return;
    review.rows.splice(from, 1);
    review.rows.splice(to, 0, row);
    said = `${row.cue}, ${review.rows.filter((other) => other.kept).findIndex((other) => other.key === row.key) + 1} of ${kept.length}`;
    await tick();
    const [button, other] = by < 0 ? ['.up', '.down'] : ['.down', '.up'];
    (inRow(row.key, `${button}:not(:disabled)`) ?? inRow(row.key, other!))?.focus();
  }

  const tidy = (text: string) => text.replace(/\s+/gu, ' ').trim();
  function stop(message: string, field?: HTMLElement | null) {
    problem = message;
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: 'center' });
  }

  async function add() {
    if (saving) return;
    problem = '';
    if (!kept.length) return stop('Keep at least one item.');
    if (!review.title.trim()) return stop('Give the lesson a title.', page?.querySelector<HTMLElement>('#title'));
    if (!picked && !review.name.trim()) return stop('Choose a language.', page?.querySelector<HTMLElement>('#language'));
    const blank = kept.find((row) => !row.cue.trim());
    if (blank) return stop('Add a reminder, or leave this item out.', inRow(blank.key, '.cue'));

    saving = true;
    const entries = kept.map(({ cue, expression, note }): DraftEntry => ({ cue: tidy(cue), expression: expression.trim(), note: note.trim() }));
    try {
      const id = await saveDraft({ ...draft, title: tidy(review.title), level: review.level, entries }, language ? { languageId: language.id } : { newLanguage: tidy(review.name) });
      forgetReview(draft.id);
      router.replace(lessonPath(id));
    } catch (error) {
      // Only the word back to the server got lost. The lesson is here.
      if (library.lesson(draft.id)) {
        forgetReview(draft.id);
        return router.replace(lessonPath(draft.id));
      }
      const status = (error as { status?: number })?.status;
      saving = false;
      if (status === 404 || status === 410) return ongone();
      if (status === 401) void account.check();
      problem = error instanceof DOMException && error.name === 'QuotaExceededError' ? 'This device is out of space, so nothing was added.'
        : status === 409 ? 'This draft is open somewhere else. Try again in a minute.'
        : navigator.onLine ? 'We couldn’t add the lesson. Try again.' : 'You’re offline. Connect and try again.';
    }
  }

  async function discard(close: () => void) {
    if (doing) return;
    doing = true;
    stuck = '';
    try {
      await discardDraft(draft.id);
    } catch (error) {
      const status = (error as { status?: number })?.status;
      if (status !== 404 && status !== 410) {
        doing = false;
        if (status === 401) void account.check();
        stuck = status === 409 ? 'This draft is open somewhere else. Try again in a minute.' : navigator.onLine ? 'We couldn’t discard the draft. Try again.' : 'You’re offline. Connect and try again.';
        return;
      }
    }
    forgetReview(draft.id);
    notice.show('The draft was discarded.');
    close();
    router.leave('#/connections');
  }

  /** A line of text, not a paragraph. */
  const oneLine = (event: KeyboardEvent & { currentTarget: HTMLElement }) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    event.currentTarget.blur();
  };
</script>

<main class="wrap reviewing" bind:this={page} inert={saving}>
  <header>
    <div class="top">
      <button class="round filled" aria-label="Back to connected apps" onclick={() => router.leave('#/connections')}><ArrowLeft /></button>
      <button class="btn small quiet" onclick={() => { stuck = ''; discarding = true; }}>Discard draft</button>
    </div>
    <h1 tabindex="-1">Review draft</h1>
    <p class="soft">You can check the wording with a speaker after you add the lesson. <span class="until">Expires {day.format(draft.expiresAt)}.</span></p>
  </header>

  <section class={['card', 'about', { asks: !picked && languages.length }]} aria-label="Lesson">
    <label class="field title"><span>Lesson title</span><input id="title" bind:value={review.title} maxlength="100" autocomplete="off" dir="auto" oninput={() => (problem = '')} /></label>
    {#if languages.length}
      <div class="field"><span aria-hidden="true">Language</span><Pick class="pick" label="Language" value={picked} options={[...languages.map(({ id, name }) => ({ value: id, label: name })), { value: '', label: 'New language' }]} onchange={(id) => { review.language = id; if (!id && languages.some(({ name }) => same(name, review.name))) review.name = ''; problem = ''; }} /></div>
    {/if}
    {#if !picked}<label class="field new"><span>{languages.length ? 'New language' : 'Language'}</span><input id="language" bind:value={review.name} maxlength="100" autocomplete="off" dir="auto" placeholder="Language name" oninput={() => (problem = '')} /></label>{/if}
    <div class="field kind"><span aria-hidden="true">Kind of lesson</span><Choose label="Kind of lesson" fill value={review.level} options={[{ value: 'words', label: 'Words' }, { value: 'routines', label: 'Routine' }]} onchange={(level) => (review.level = level)} /></div>
  </section>

  <section aria-labelledby="items">
    <div class="head">
      <h2 id="items" tabindex="-1">{kept.length < review.rows.length ? `${kept.length} of ${many(review.rows.length, 'item')}` : many(review.rows.length, 'item')}</h2>
      {#if repeats.size}<button class="btn small" onclick={skip}>Skip repeats<span class="nums count">{repeats.size}</span></button>{/if}
    </div>
    <ol class="card" bind:this={list}>
      {#each review.rows as row, i (row.key)}
        {const n = $derived(kept.indexOf(row) + 1)}
        {const name = $derived(row.cue.trim() || `item ${i + 1}`)}
        <li data-row={row.key} class={{ steps, out: !row.kept }}>
          {#if row.kept}
            {#if steps}<span class="n nums" aria-hidden="true">{n}</span>{/if}
            <div class="text">
              <textarea class="cue" {@attach grow(row.cue)} bind:value={row.cue} rows="1" maxlength="200" dir="auto" autocomplete="off" aria-label="Your reminder, {i + 1}" placeholder="Your reminder" aria-invalid={!row.cue.trim()} oninput={() => (problem = '')} onkeydown={oneLine}></textarea>
              <textarea class="said" {@attach grow(row.expression)} bind:value={row.expression} rows="1" maxlength="300" dir="auto" autocapitalize="off" autocomplete="off" spellcheck="false" aria-label="What they say, {i + 1}" placeholder="What they say (optional)" onkeydown={oneLine}></textarea>
              {#if row.note || noting.includes(row.key)}<textarea class="note" {@attach grow(row.note)} bind:value={row.note} rows="1" maxlength="1000" dir="auto" autocomplete="off" aria-label="Note, {i + 1}" placeholder="Note (optional)"></textarea>{/if}
              {#if repeats.has(row.key)}<p class="repeat small">Possible repeat</p>{/if}
            </div>
            <div class="do">
              {#if steps}
                <button class="round small up" aria-label="Move {name} up" disabled={beside(i, -1) < 0} onclick={() => move(row, -1)}><ArrowUp /></button>
                <button class="round small down" aria-label="Move {name} down" disabled={beside(i, 1) < 0} onclick={() => move(row, 1)}><ArrowDown /></button>
              {/if}
              {#if !row.note && !noting.includes(row.key)}<button class="round small add" aria-label="Add a note to {name}" title="Add a note" onclick={() => note(row)}><NotebookPen /></button>{/if}
              <button class="round small toggle" aria-label="Leave out {name}" title="Leave out" onclick={() => toggle(row)}><X /></button>
            </div>
          {:else}
            <span class="gone" dir="auto">{row.cue || row.expression || name}</span>
            <button class="btn small on-raised toggle" onclick={() => toggle(row)}>Keep<span class="hidden">{name}</span></button>
          {/if}
        </li>
      {/each}
    </ol>
    <span class="hidden" aria-live="polite">{said}</span>
  </section>
</main>

<div class="wrap foot">
  <div class="bar">
    <p role="status" class={{ problem }}>{#if problem || !kept.length}{problem || 'Keep at least one item.'}{:else}{many(kept.length, 'item')}{#if into}<span class="into">{' '}in {into}</span>{/if}{/if}</p>
    <button class="btn primary" aria-disabled={saving || !kept.length} onclick={add}>{saving ? 'Adding…' : 'Add lesson'}</button>
  </div>
</div>

{#if discarding}
  <Sheet title="Discard this draft?" onclose={() => (discarding = false)}>
    <p>You can’t undo this.</p>
    {#if stuck}<p class="stuck" role="alert">{stuck}</p>{/if}
    {#snippet foot(close)}
      <button class="btn quiet" onclick={close}>Keep draft</button>
      <button class="btn primary" aria-disabled={doing} onclick={() => discard(close)}>{doing ? 'Discarding…' : 'Discard draft'}</button>
    {/snippet}
  </Sheet>
{/if}

<style>
  main { flex: 1; display: grid; gap: 28px; align-content: start; padding-block: calc(18px + env(safe-area-inset-top)) 32px; transition: opacity 0.2s ease-out; }
  main[inert] { opacity: 0.5; }
  .top { display: flex; align-items: center; justify-content: space-between; margin-bottom: clamp(16px, var(--short) * 0.03, 32px); }
  .top .quiet { margin-right: -16px; }
  h1 { margin-bottom: 10px; }
  .until { white-space: nowrap; }
  .card { border-radius: 28px; background: var(--raised); }

  .about { display: grid; grid-template-columns: minmax(0, 1fr) minmax(180px, 260px) 220px; gap: 18px; align-items: start; padding: 22px 26px 26px; }
  .asks { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .about input { background: var(--paper); }
  .about :global(.pick) { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; min-height: 52px; padding: 8px 14px 8px 18px; border-radius: 16px; background: var(--paper); box-shadow: inset 0 0 0 1px var(--line); text-align: left; overflow-wrap: anywhere; }
  .about :global(.pick svg) { width: 20px; height: 20px; color: var(--ink-2); }
  .kind :global(fieldset) { min-height: 52px; border-radius: 26px; }
  .kind :global(label) { min-height: 44px; border-radius: 22px; }

  .head { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 44px; margin-bottom: 10px; }
  h2 { font-size: 1.5rem; letter-spacing: -0.026em; }
  .count { color: var(--ink-2); font-weight: 500; }

  ol { padding: 8px 14px 8px 26px; }
  li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 14px; align-items: start; padding-block: 10px; }
  li + li { border-top: 1px solid var(--line); }
  .steps:not(.out) { grid-template-columns: 1.4em minmax(0, 1fr) auto; }
  .n { padding-top: 10px; color: var(--ink-2); font-weight: 550; line-height: 1.5rem; }
  .text { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 28px; }
  /* They read as a list until someone goes to change one. */
  .text textarea { width: calc(100% + 24px); min-height: 44px; margin-inline: -12px; padding: 9px 12px; border-radius: 14px; background: transparent; line-height: 1.5rem; resize: none; field-sizing: content; overflow: hidden; scroll-margin-block: 24px 120px; }
  .text textarea:not(:focus-visible, [aria-invalid='true']) { box-shadow: none; }
  .text textarea[aria-invalid='true']:not(:focus-visible) { box-shadow: inset 0 0 0 1.5px var(--ink-2); }
  .text textarea:focus-visible { background: var(--paper); }
  .cue { font-weight: 550; }
  .text .said { padding-block: 8px; font-size: 1.25rem; line-height: 1.625rem; }
  .text .said::placeholder { font-family: var(--ui); font-size: 1.0625rem; }
  .text .note { grid-column: 1 / -1; color: var(--ink-2); font-size: 0.9375rem; line-height: 1.35; }
  .repeat { grid-column: 1 / -1; justify-self: start; margin: 2px 0 6px; padding: 3px 12px; border-radius: 14px; background: var(--sand); font-weight: 550; }
  /* As wide with a button fewer, so every row's columns line up. */
  .do { display: flex; justify-content: flex-end; gap: 2px; min-width: 82px; padding-top: 2px; color: var(--ink-2); }
  .steps .do { min-width: 166px; }
  .do .round { color: inherit; }
  .out { align-items: center; padding-block: 8px; }
  .gone { color: var(--ink-2); text-decoration: line-through; text-decoration-thickness: 1px; overflow-wrap: anywhere; }
  .out .btn { margin-right: 4px; }

  .foot { position: sticky; z-index: 5; bottom: 0; padding-bottom: calc(max(16px, env(safe-area-inset-bottom))); background: linear-gradient(to top, var(--paper) 40%, rgb(243 240 232 / 0)); pointer-events: none; }
  .bar { display: flex; align-items: center; justify-content: space-between; gap: 8px 20px; padding: 10px 10px 10px 26px; border-radius: 34px; background: var(--raised); box-shadow: var(--lift); pointer-events: auto; }
  .bar p { color: var(--ink-2); font-weight: 500; line-height: 1.3; overflow-wrap: anywhere; }
  .bar .problem { color: var(--ink); font-weight: 550; }
  .bar .btn { flex: none; min-width: 9.5em; }
  .stuck { margin-top: 12px; font-weight: 550; }

  @media (hover: hover) {
    .text textarea:hover:not(:focus-visible) { background: var(--paper); }
    .do .round:hover:not(:disabled) { color: var(--ink); }
    .about :global(.pick:hover) { background: var(--sunken); }
  }
  @media (max-width: 899px) {
    .about { grid-template-columns: repeat(2, minmax(0, 1fr)); padding: 20px; }
    .about:not(.asks) .title { grid-column: 1 / -1; }
  }
  @media (max-width: 640px) {
    main { gap: 22px; }
    .about { grid-template-columns: minmax(0, 1fr) !important; gap: 16px; }
    ol { padding: 6px 8px 6px 20px; }
    li { gap: 0 8px; }
    .text { grid-template-columns: minmax(0, 1fr); }
    .text textarea { width: calc(100% + 16px); margin-inline: -8px; padding-inline: 8px; }
    .text .said { margin-top: -6px; }
    /* One under the other, so the words keep the width. */
    .do { flex-direction: column; justify-content: flex-start; min-width: 0; }
    .do .toggle { order: -1; }
    .steps .do { display: grid; min-width: 82px; align-content: start; grid-template-columns: repeat(2, auto); }
    .steps .up, .steps .down { order: 2; }
    .steps .toggle { order: 1; grid-column: 2; }
    .steps:not(.out) { grid-template-columns: 1.1em minmax(0, 1fr) auto; }
    .bar { padding-left: 22px; }
    .into { display: none; }
    .bar .btn { min-width: 0; }
  }
  @media (max-width: 350px) { .bar { flex-direction: column; align-items: stretch; padding: 14px; border-radius: 28px; } .bar p { text-align: center; } }
  @media (forced-colors: active) { .bar, .repeat { outline: 1px solid; } }
</style>
