<script lang="ts">
  import { ChevronDown, FileArchive, TriangleAlert } from '@lucide/svelte';
  import { onDestroy, tick, untrack } from 'svelte';
  import { slide } from 'svelte/transition';
  import { size } from '../components/CloudStorage.svelte';
  import Sheet from '../components/Sheet.svelte';
  import { account } from '../lib/account.svelte';
  import { languagesInOrder } from '../lib/current.svelte';
  import { alreadyImported, importImmerse, inspectImmerse, type ImmerseLesson, type ImmersePreview } from '../lib/immerse';
  import { immerseCopy as copy } from '../lib/immerse-copy';
  import { discardImport, pendingImport, type PendingImport } from '../lib/immerse-recovery';
  import { library } from '../lib/library.svelte';
  import { notice } from '../lib/notice.svelte';
  import { prefs } from '../lib/prefs.svelte';
  import { router } from '../lib/route.svelte';
  import { LEVELS, type Level } from '../lib/types';

  /** Lessons from another app's export. Nothing is saved until someone has seen what's in it and says so. */
  let stage = $state<'pick' | 'reading' | 'preview' | 'saving' | 'discarding'>('pick');
  let preview = $state.raw<ImmersePreview | null>(null);
  let problem = $state('');
  /** An import that was cut off, as when a phone closes the page. No other can start until it's finished or discarded. */
  let pending = $state.raw<PendingImport | null>(null);
  /** Whether that's known yet. */
  let looked = $state(false);
  let discarding = $state(false);
  /** A language's id, `new`, or nothing while it's still to be chosen. */
  let where = $state('');
  let name = $state('');
  /** What someone left out. All the rest comes along. */
  let left = $state.raw<ReadonlySet<string>>(new Set());
  let open = $state.raw<ReadonlySet<Level>>(new Set());
  let progress = $state.raw({ done: 0, total: 0 });
  /** Whether to give up on saving is being asked. Until that's answered, it goes on. */
  let asking = $state(false);
  let stopping = $state(false);
  let unnamed = $state(false);
  let heading = $state<HTMLElement>();
  let bar = $state<HTMLElement>();
  let select = $state<HTMLSelectElement>();
  let field = $state<HTMLInputElement>();

  /** Whose file this is, and what's being done with it. Neither outlives the account that chose it. */
  let owner: string | null = null;
  let work: AbortController | null = null;
  let gone = false;
  /** Whose unfinished import was asked for, and how many times. Only the latest answer counts. */
  let asked: string | null | undefined;
  let looks = 0;
  /** The extra place in the tab's history is being given back. */
  let returning = false;

  const same = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
  const languages = $derived(languagesInOrder().filter((language) => !language.sample));
  /** Naming a language that's already here means that one. */
  const language = $derived(languages.find((one) => (where === 'new' ? same(one.name, name) : one.id === where)));
  const here = $derived(new Set(language ? preview?.lessons.filter((lesson) => alreadyImported(library, lesson, language.id)).map(({ id }) => id) : []));
  const lessons = $derived(preview?.lessons ?? []);
  const chosen = $derived(lessons.filter(({ id }) => !here.has(id) && !left.has(id)));
  const levels = $derived(LEVELS.map(({ id, name }) => ({ id, name, all: lessons.filter((lesson) => lesson.level === id) })).filter(({ all }) => all.length));

  /** Where the unfinished import was going. A new language has a name but isn't here yet, and one that was here may be gone. */
  const into = $derived.by(() => {
    if (!pending) return '';
    const { destination } = pending;
    return 'newLanguage' in destination ? destination.newLanguage : (languages.find(({ id }) => id === destination.languageId)?.name ?? '');
  });

  type Count = 'recordings' | 'images' | 'transcripts' | 'missingRecordings' | 'missingImages' | 'ambiguous';
  const total = (count: Count) => lessons.reduce((sum, lesson) => sum + (count === 'missingImages' && lesson.level !== 'words' ? 0 : lesson[count]), 0);
  const holds = (count: (what: Count) => number) => (['recordings', 'images', 'transcripts'] as const).flatMap((what) => (count(what) ? copy[what](count(what)) : []));
  const lacks = (count: (what: Count) => number) => (['missingRecordings', 'missingImages', 'ambiguous'] as const).flatMap((what) => (count(what) ? copy[what](count(what)) : []));
  const of = (lesson: ImmerseLesson) => (what: Count) => (what === 'missingImages' && lesson.level !== 'words' ? 0 : lesson[what]);

  /** Everything has been copied and it's being made part of the library, which can't be called off. */
  const finishing = $derived(stage === 'saving' && progress.total > 0 && progress.done >= progress.total);
  const known = $derived(stage === 'saving' && !stopping && progress.total > 0);
  const part = $derived(known ? Math.min(1, progress.done / progress.total) : 0);
  const doing = $derived(stage === 'reading' ? copy.reading : stage === 'discarding' ? copy.discarding : stage !== 'saving' ? (pending ? copy.resumeTitle : copy.title) : finishing ? copy.finishing : stopping ? copy.stopping : known ? copy.saving : copy.preparing);

  const hint = $derived(stage === 'reading' ? copy.readingHint : finishing ? copy.finishingHint : stopping ? copy.stoppingHint : known ? copy.savingHint : copy.preparingHint);

  /** Going back while saving lands on this same screen, which then asks. See `router.step`. */
  async function unstep() {
    returning = true;
    await router.unstep();
    returning = false;
  }
  const ask = () => {
    if (!stopping && !finishing && !returning) asking = true;
  };
  function wentBack() {
    if (stage !== 'saving' || returning || account.closing) return;
    router.step();
    ask();
  }
  /** The ways out at the top of the screen ask first as well. A link opened in another tab leaves nothing. */
  function pressed(event: MouseEvent) {
    if (stage !== 'saving' || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!(event.target as Element).closest('a[href^="#"]')) return;
    event.preventDefault();
    ask();
  }
  function stop(close: () => void) {
    if (finishing) return;
    stopping = true;
    close();
    work?.abort();
    void begin();
  }

  function clear() {
    work?.abort();
    work = null;
    owner = null;
    preview = null;
    stage = 'pick';
  }
  /** Finds out whether an import was cut off. If that can't be told, what was known stays. */
  async function look() {
    const mine = ++looks;
    const found = await pendingImport().catch(() => pending);
    if (mine !== looks || gone) return;
    pending = found;
    looked = true;
  }
  /** Another tab may have finished or discarded it while this one was out of sight. */
  async function returned() {
    if (document.hidden || !pending || stage !== 'pick') return;
    await look();
    if (pending || stage !== 'pick') return;
    problem = '';
    discarding = false;
  }
  function reset() {
    clear();
    void look();
    void begin();
  }

  // Another person's library may be about to open here.
  $effect(() => {
    const id = account.activeId;
    untrack(() => {
      if (id !== asked) {
        asked = id;
        looks++;
        pending = null;
        looked = discarding = false;
        if (stage === 'discarding') clear();
        if (id) void look();
      }
      if (!owner || id === owner) return;
      const saving = stage === 'saving';
      clear();
      problem = copy.changed;
      if (saving) void unstep();
    });
  });
  onDestroy(() => {
    gone = true;
    clear();
  });

  // Messages stay clear of the bar, and so does a field above a phone's keyboard.
  $effect(() => {
    if (!bar) return;
    // The bar this began with. `bar` is empty by the time its last change of size is told.
    const it = bar;
    const { style } = document.documentElement;
    const seen = new ResizeObserver(() => style.setProperty('--floor', getComputedStyle(it).position === 'sticky' ? `${it.offsetHeight}px` : '0px'));
    seen.observe(it);
    return () => {
      seen.disconnect();
      style.removeProperty('--floor');
    };
  });

  /** The start of whatever is showing now. */
  async function begin() {
    await tick();
    scrollTo(0, 0);
    heading?.focus({ preventScroll: true });
  }

  async function read(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    problem = '';
    if (!/\.zip$/i.test(file.name)) return void (problem = copy.invalid);
    if (!account.activeId) return void (problem = copy.changed);
    const mine = (work = new AbortController());
    owner = account.activeId;
    stage = 'reading';
    try {
      const found = await inspectImmerse(file, mine.signal);
      if (work !== mine) return;
      if (!found.lessons.length) throw new DOMException('', 'DataError');
      // A few lessons are read as they are. A few hundred start folded away.
      open = new Set(found.lessons.length <= 12 ? LEVELS.map(({ id }) => id) : []);
      unnamed = false;
      if (pending) {
        const { archive, destination, selected } = pending;
        const ids = new Set(found.lessons.map(({ id }) => id));
        const other = found.archive !== archive;
        if (other || !into || !selected.every((id) => ids.has(id))) {
          clear();
          problem = other ? copy.wrongZip : copy.unavailable;
          return void begin();
        }
        // As it was chosen before. It's also what's there to change if this is cancelled.
        where = 'languageId' in destination ? destination.languageId : 'new';
        name = into;
        left = new Set([...ids].filter((id) => !selected.includes(id)));
        preview = found;
        stage = 'preview';
        return void begin();
      }
      const known = found.language.trim();
      const match = known && languages.find((one) => same(one.name, known));
      where = match ? match.id : known || !languages.length ? 'new' : '';
      name = known;
      left = new Set();
      preview = found;
      stage = 'preview';
      void begin();
    } catch (error) {
      if (work !== mine) return;
      clear();
      const why = (error as Error)?.name;
      if (why !== 'AbortError') problem = why === 'DataError' ? copy.invalid : why === 'QuotaExceededError' ? copy.quota : why === 'InvalidStateError' ? copy.changed : copy.error;
    }
  }

  async function save() {
    if (stage !== 'preview' || !preview || !owner || !(pending || chosen.length)) return;
    problem = '';
    const again = pending;
    if (!again && !language && (where !== 'new' || !name.trim())) {
      unnamed = true;
      return (where === 'new' ? field : select)?.focus();
    }
    const mine = (work = new AbortController());
    progress = { done: 0, total: 0 };
    asking = stopping = false;
    stage = 'saving';
    router.step();
    void begin();
    try {
      const { languageId, added } = await importImmerse(library, owner, preview, again?.destination ?? (language ? { languageId: language.id } : { newLanguage: name.trim() }), again?.selected ?? chosen.map(({ id }) => id), mine.signal, (done, total) => {
        if (work === mine) progress = { done, total };
      }, again?.id);
      // It may have finished just as someone went elsewhere. They're told, and stay where they are.
      if (work !== mine) return void (gone && account.activeId && notice.show(copy.success(added)));
      await unstep();
      if (work !== mine) return void (gone && account.activeId && notice.show(copy.success(added)));
      work = null;
      owner = null;
      prefs.set({ language: languageId });
      router.replace('#/');
      notice.show(copy.success(added));
    } catch (error) {
      const why = (error as Error)?.name;
      if (work === mine) await unstep();
      if (work === mine) await look();
      if (work !== mine) return;
      // What's left to finish may be another tab's.
      if (why === 'InvalidStateError' || why === 'DataError' || (pending && pending.archive !== preview?.archive)) {
        clear();
        problem = why === 'DataError' ? copy.invalid : pending ? copy.unavailable : copy.changed;
        return void begin();
      }
      work = null;
      stage = 'preview';
      if (why !== 'AbortError') problem = why === 'QuotaExceededError' ? copy.quota : copy.error;
      void begin();
    }
  }

  async function discard(close: () => void) {
    if (stage !== 'pick' || !pending) return;
    const { id } = pending;
    // Leaving, or another account, calls it off while it's still waiting its turn.
    const mine = (work = new AbortController());
    problem = '';
    stage = 'discarding';
    close();
    void begin();
    const failed = await discardImport(id, mine.signal).then(() => '', (error) => {
      const why = (error as Error)?.name;
      return why === 'TimeoutError' ? copy.discardBusy : why === 'InvalidStateError' ? copy.unavailable : copy.discardError;
    });
    if (work !== mine) return;
    await look();
    if (work !== mine) return;
    work = null;
    stage = 'pick';
    if (pending) problem = failed;
    void begin();
  }

  function bring(some: ImmerseLesson[], on: boolean) {
    const next = new Set(left);
    for (const { id } of some) if (on) next.delete(id); else next.add(id);
    left = next;
  }
  function fold(level: Level) {
    const next = new Set(open);
    if (!next.delete(level)) next.add(level);
    open = next;
  }
  const quick = () => ({ duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180 });
</script>

<svelte:window onbeforeunload={(event) => stage === 'saving' && event.preventDefault()} onpopstate={wentBack} onclickcapture={pressed} />
<svelte:document onvisibilitychange={returned} />

<main class={['wrap', { reviewed: stage === 'preview' && !pending }]}>
  {#if stage === 'preview' && preview && !pending}
    <header>
      <p class="soft">{copy.title}</p>
      <h1 tabindex="-1" bind:this={heading}>{copy.lessonCount(lessons.length)}</h1>
      <p class="lead">{holds(total).join(' · ')}</p>
      {#if problem}<p class="problem" role="alert"><TriangleAlert />{problem}</p>{/if}
      {const notes = $derived([...(here.size ? [`${copy.already}: ${copy.lessonCount(here.size)}`] : []), ...lacks(total), ...(preview.duplicateFiles ? [copy.duplicateFiles(preview.duplicateFiles)] : []), ...(preview.ignoredFiles ? [copy.ignoredFiles(preview.ignoredFiles)] : [])])}
      {#if notes.length}<ul class="notes small">{#each notes as note (note)}<li>{note}</li>{/each}</ul>{/if}
    </header>

    <section aria-labelledby="into">
      <div class="about">
        <h2 id="into">{languages.length ? copy.selectLanguage : copy.newLanguage}</h2>
        {#if !preview.language.trim()}<p class="soft small" id="unknown">{copy.languageHint}</p>{/if}
      </div>
      <div class="card">
        {#if languages.length}
          <div class="select">
            <select bind:this={select} bind:value={where} aria-labelledby="into" aria-describedby={preview.language.trim() ? undefined : 'unknown'} aria-invalid={unnamed && !where} onchange={() => (unnamed = false)}>
              <option value="" disabled>{copy.selectLanguage}</option>
              {#each languages as one (one.id)}<option value={one.id}>{one.name}</option>{/each}
              <option value="new">{copy.newLanguage}</option>
            </select>
            <ChevronDown />
          </div>
        {/if}
        {#if where === 'new'}
          <label class="field"><span>{copy.languageName}</span><input bind:this={field} bind:value={name} maxlength="100" autocomplete="off" aria-invalid={unnamed && !name.trim()} oninput={() => (unnamed = false)} onchange={() => { if (language) where = language.id; }} /></label>
        {/if}
      </div>
    </section>

    <section aria-labelledby="which">
      <div class="about">
        <h2 id="which">{copy.lessons}</h2>
        <p class="soft small">{copy.previewHint}</p>
        {#if lessons.length > here.size}
          <div class="quick">
            <button class="btn small" disabled={chosen.length === lessons.length - here.size} onclick={() => (left = new Set())}>{copy.all}</button>
            <button class="btn small quiet" disabled={!chosen.length} onclick={() => bring(lessons, false)}>{copy.none}</button>
          </div>
        {/if}
      </div>
      <div class="card levels">
        {#each levels as { id, name, all } (id)}
          {const free = $derived(all.filter((lesson) => !here.has(lesson.id)))}
          {const on = $derived(free.filter((lesson) => !left.has(lesson.id)).length)}
          <div class="level">
            <div class="top">
              <label class="tick"><input type="checkbox" aria-label={name} checked={free.length ? on === free.length : true} indeterminate={on > 0 && on < free.length} disabled={!free.length} onchange={(event) => bring(free, event.currentTarget.checked)} /></label>
              <button class="fold" aria-expanded={open.has(id)} aria-controls="level-{id}" onclick={() => fold(id)}>
                <h3>{name}</h3><span class="soft small nums">{free.length ? `${on.toLocaleString()} / ${free.length.toLocaleString()}` : copy.already}</span><ChevronDown />
              </button>
            </div>
            {#if open.has(id)}
              <ul id="level-{id}" transition:slide={quick()}>
                {#each all as lesson (lesson.id)}
                  {const known = $derived(here.has(lesson.id))}
                  {const missing = $derived(lacks(of(lesson)))}
                  <li>
                    <label class={['lesson', { known }]}>
                      <span class="tick"><input type="checkbox" checked={known || !left.has(lesson.id)} disabled={known} onchange={(event) => bring([lesson], event.currentTarget.checked)} /></span>
                      <span class="what">
                        <b dir="auto">{lesson.title}</b>
                        <span class="soft small">{[copy.plan(lesson.plan), ...(known ? [copy.already] : holds(of(lesson)))].join(' · ')}</span>
                        {#if missing.length && !known}<span class="lacking small"><TriangleAlert /><span>{missing.join(' · ')}</span></span>{/if}
                      </span>
                    </label>
                  </li>
                {/each}
              </ul>
            {/if}
          </div>
        {/each}
      </div>
    </section>

    <div class="bar" bind:this={bar}>
      <p class="soft small">{copy.sync}</p>
      <div class="go">
        <p class="small" role="status">{#if chosen.length}<b>{copy.lessonCount(chosen.length)}</b><span class="soft">{size(chosen.reduce((sum, { bytes }) => sum + bytes, 0))}</span>{:else if here.size === lessons.length}<b>{copy.already}</b>{:else}<b>{copy.lessonCount(0)}</b>{/if}</p>
        <button class="btn quiet" onclick={reset}>{copy.cancel}</button>
        <button class="btn primary" disabled={!chosen.length} onclick={save}>{copy.import}</button>
      </div>
    </div>
  {:else}
    <div class="alone">
      <h1 tabindex="-1" aria-live="polite" bind:this={heading}>{doing}</h1>
      {#snippet picker(label: string)}
        <label class="btn primary choose"><FileArchive />{label}<input type="file" class="hidden" accept=".zip,application/zip" onchange={(event) => read(event.currentTarget)} /></label>
      {/snippet}
      {#if pending && (stage === 'pick' || stage === 'preview')}
        {const ready = $derived(stage === 'preview')}
        {const { done, total, bytes, selected } = $derived(pending)}
        <!-- Without its language it can only be discarded. -->
        <p class="lead">{!into ? copy.unavailable : ready ? copy.resumeReady(done, total) : copy.resumeHint(done, total)}</p>
        {#if problem && (into || problem !== copy.unavailable)}<p class="problem" role="alert"><TriangleAlert />{problem}</p>{/if}
        <div class="card kept">
          <p>{#if into}<b dir="auto">{into}</b>{/if}<span class="soft small">{copy.lessonCount(selected.length)}</span></p>
          {#if total}
            <div class="far">
              <div class="track" aria-hidden="true"><span style:scale="{Math.min(1, done / total)} 1"></span></div>
              <!-- What discarding it would free. -->
              {#if bytes}<p class="soft small nums">{size(bytes)}</p>{/if}
            </div>
          {/if}
        </div>
        <div class="ways">
          {#if ready}
            <button class="btn primary" disabled={!into} onclick={save}>{copy.resumeImport}</button>
            <button class="btn quiet" onclick={reset}>{copy.cancel}</button>
          {:else}
            {#if into}{@render picker(copy.resumeChoose)}{/if}
            <button class="btn quiet" onclick={() => (discarding = true)}>{copy.discard}</button>
          {/if}
        </div>
      {:else if stage === 'pick'}
        {#if looked}
          <p class="lead">{copy.intro}</p>
          {#if problem}<p class="problem" role="alert"><TriangleAlert />{problem}</p>{/if}
          {@render picker(copy.chooseFile)}
        {/if}
      {:else if stage !== 'discarding'}
        {#if known}
          <div class="far">
            <div class="track" role="progressbar" aria-label={copy.saving} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(part * 100)} aria-valuetext={copy.progress(progress.done, progress.total)}><span style:scale="{part} 1"></span></div>
            <p class="soft small nums">{copy.progress(progress.done, progress.total)}</p>
          </div>
        {/if}
        <p class="lead">{hint}</p>
        {#if stage === 'reading'}<button class="btn" onclick={clear}>{copy.cancel}</button>
        {:else if !finishing && !stopping}
          <button class="btn" onclick={ask}>{copy.cancelImport}</button>
        {/if}
      {/if}
    </div>
  {/if}
</main>

{#if asking && !finishing && stage === 'saving'}
  <Sheet title={copy.confirmCancel} onclose={() => (asking = false)}>
    <p>{copy.cancelHint}</p>
    {#snippet foot(close)}
      <button class="btn quiet" onclick={() => stop(close)}>{copy.cancelImport}</button>
      <button class="btn primary" onclick={close}>{copy.keepImporting}</button>
    {/snippet}
  </Sheet>
{/if}

{#if discarding && pending}
  <Sheet title={copy.discardTitle} onclose={() => (discarding = false)}>
    <p>{copy.discardHint}</p>
    {#snippet foot(close)}
      <button class="btn quiet" onclick={() => discard(close)}>{copy.discard}</button>
      <button class="btn primary" onclick={close}>{copy.keep}</button>
    {/snippet}
  </Sheet>
{/if}

<style>
  main { flex: 1; display: grid; align-content: start; gap: 40px; padding-block: clamp(20px, var(--short) * 0.04, 40px) 64px; }
  .reviewed { padding-bottom: 0; }
  header { display: grid; gap: 8px; }
  .lead { max-width: 52ch; color: var(--ink-2); }
  .alone { display: grid; justify-items: start; gap: 18px; width: min(100%, 560px); padding-top: clamp(12px, var(--short) * 0.1, 96px); }
  .alone .btn { margin-top: 8px; }
  .kept { width: 100%; }
  .kept p { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 2px 16px; }
  .kept b { font-weight: 550; overflow-wrap: anywhere; }
  .ways { display: flex; flex-wrap: wrap; gap: 0 8px; width: 100%; }
  .problem { display: flex; gap: 10px; padding: 12px 18px; border-radius: 16px; background: var(--raised); font-weight: 500; }
  .problem :global(svg) { width: 20px; height: 20px; margin-top: calc((1lh - 20px) / 2); }
  .notes { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .notes li { padding: 5px 13px; border-radius: 16px; background: var(--sunken); }

  section { display: grid; grid-template-columns: minmax(0, 4fr) minmax(0, 7fr); gap: 14px clamp(24px, 5vw, 72px); align-items: start; }
  .about { display: grid; gap: 14px; padding-top: 4px; }
  .about > p { max-width: 52ch; }
  .quick { display: flex; flex-wrap: wrap; gap: 4px; }
  .card { display: grid; gap: 16px; padding: 24px 26px; border-radius: 28px; background: var(--raised); }
  .select { position: relative; }
  .select select { padding-right: 48px; appearance: none; background: var(--paper); text-overflow: ellipsis; cursor: pointer; }
  .select :global(svg) { position: absolute; right: 16px; top: 50%; width: 20px; height: 20px; translate: 0 -50%; color: var(--ink-2); pointer-events: none; }
  .card input:not([type='checkbox']) { background: var(--paper); }
  [aria-invalid='true'] { box-shadow: inset 0 0 0 2px var(--ink) !important; }

  .levels { gap: 0; padding-block: 8px; }
  .level + .level { border-top: 1px solid var(--line); }
  .top { display: flex; align-items: center; }
  .tick { display: grid; place-items: center; flex: none; width: 48px; height: 48px; margin-left: -12px; }
  label.tick, .lesson { cursor: pointer; }
  .tick input { width: 24px; height: 24px; margin: 0; display: grid; place-items: center; appearance: none; border-radius: 8px; background: var(--paper); box-shadow: inset 0 0 0 1.5px var(--ink-2); cursor: inherit; transition: background-color 0.14s ease-out; }
  .tick input:is(:checked, :indeterminate) { background: var(--ink); box-shadow: none; }
  .tick input::before { content: ''; width: 14px; height: 14px; background: var(--paper); opacity: 0; clip-path: polygon(8% 50%, 22% 36%, 40% 55%, 78% 14%, 92% 27%, 41% 83%); }
  .tick input:indeterminate::before { clip-path: inset(6px 1px round 1px); }
  .tick input:is(:checked, :indeterminate)::before { opacity: 1; }
  .tick input:disabled { opacity: 0.34; }
  .fold { flex: 1; display: flex; align-items: center; gap: 12px; min-height: 64px; margin-right: -12px; padding: 8px 12px 8px 6px; border-radius: var(--round); }
  .fold h3 { flex: 1; }
  .fold :global(svg) { width: 20px; height: 20px; color: var(--ink-2); transition: rotate 0.2s var(--settle); }
  .fold[aria-expanded='true'] :global(svg) { rotate: 180deg; }
  .fold:focus-visible { outline-offset: -3px; }
  .level ul { padding-bottom: 12px; }
  .lesson { display: flex; padding-block: 6px; }
  .known { cursor: default; }
  .known b { color: var(--ink-2); }
  .lesson .tick { margin-left: 0; }
  .what { flex: 1; display: grid; gap: 2px; padding: 11px 0 6px 6px; line-height: 1.4; overflow-wrap: anywhere; }
  .what b { font-weight: 550; }
  .lacking { display: flex; gap: 7px; font-weight: 500; }
  .lacking :global(svg) { width: 16px; height: 16px; margin-top: calc((1lh - 16px) / 2); }
  @media (hover: hover) { .fold:hover { background: rgb(28 26 24 / 0.04); } .select select:hover { background: var(--sunken); } }

  .bar { position: sticky; z-index: 5; bottom: 0; display: flex; align-items: center; justify-content: space-between; gap: 12px 40px; margin-inline: calc(-1 * var(--gutter)); padding: 16px var(--gutter) max(16px, env(safe-area-inset-bottom)); border-top: 1px solid var(--line); background: var(--paper); }
  .bar > p { max-width: 48ch; }
  .go { display: flex; align-items: center; gap: 8px; flex: none; }
  .go p { display: grid; margin-right: 12px; text-align: right; white-space: nowrap; }

  .far { display: grid; gap: 8px; width: 100%; }
  /* It moves only as files are saved. WebKit takes a step back whenever a transition is cut short by the next. */
  .track { width: 100%; height: 6px; border-radius: 3px; background: rgb(28 26 24 / 0.14); overflow: hidden; }
  .track span { display: block; height: 100%; border-radius: 3px; background: var(--ink); transform-origin: left; }

  @media (max-width: 820px) {
    main { gap: 32px; }
    section { grid-template-columns: minmax(0, 1fr); }
    .about { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
    .about > p { flex: 1 0 100%; order: 1; }
    .card { padding: 20px; }
    .levels { padding-block: 6px; }
    .bar { display: grid; }
    .go p { flex: 1 0 auto; margin: 0; text-align: left; }
  }
  @media (max-width: 480px) { .alone .btn { width: 100%; } .go { flex-wrap: wrap; } .go .btn { padding-inline: 18px; } .bar { padding-block: 12px max(12px, env(safe-area-inset-bottom)); } }
  /* On its side, or with much larger text, the bar would take most of the screen. */
  @media (max-height: 480px) { .bar { position: static; } }
  @media (forced-colors: active) { .tick input { appearance: auto; } .tick input::before { content: none; } .track { forced-color-adjust: none; background: GrayText; } .track span { background: Highlight; } }
</style>
