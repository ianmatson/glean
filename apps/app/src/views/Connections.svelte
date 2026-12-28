<script lang="ts">
  import { ArrowLeft, ArrowUpRight, ChevronDown } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import { guide, providers } from '../../../../packages/connection-guide/copy';
  import Copy from '../components/Copy.svelte';
  import Sheet from '../components/Sheet.svelte';
  import { account } from '../lib/account.svelte';
  import { connections, disconnect, drafts, type Connection, type Summary } from '../lib/assistant';
  import { many } from '../lib/before';
  import { named } from '../lib/client';
  import { library } from '../lib/library.svelte';
  import { notice } from '../lib/notice.svelte';
  import { path, router } from '../lib/route.svelte';

  /** Which apps can reach the library or suggest lessons, and what they've suggested so far. */
  let apps = $state.raw<Connection[] | null>(null);
  let waiting = $state.raw<Summary[] | null>(null);
  /** Each list is asked for by itself. Neither holds up the other, and setting up never waits for either. */
  const asking = $state({ apps: false, drafts: false });
  const tried = $state({ apps: false, drafts: false });
  let offline = $state(!navigator.onLine);
  let heading = $state<HTMLElement>();
  let card = $state<HTMLElement>();
  let leaving = $state.raw<Connection | null>(null);
  let doing = $state(false);
  let problem = $state('');
  /** A draft is never more than a week from gone, so the year goes without saying. */
  const soon = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' });
  /** One app can be connected more than once. The time tells those apart. */
  const since = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  /** What to ask for once it's connected. */
  const EXAMPLES = [
    ['Make a lesson', 'Turn these notes into a Glean lesson. Leave missing translations blank.'],
    ['Practice', 'Quiz me on my latest Glean lesson and save my results.'],
    ['Build your own', 'Make a picture quiz app from my Glean photos and recordings. Save my results to Glean.'],
  ] as const;
  const pending = $derived(waiting?.filter(({ id }) => !library.lesson(id)) ?? null);

  async function ask<T>(what: 'apps' | 'drafts', get: () => Promise<T>, keep: (answer: T) => void) {
    if (asking[what]) return;
    asking[what] = true;
    try {
      keep(await get());
    } catch (error) {
      // What was there a moment ago is better than nothing.
      if ((error as { status?: number })?.status === 401) void account.check();
    }
    asking[what] = false;
    tried[what] = true;
  }
  const load = () => {
    void ask('apps', connections, (answer) => (apps = answer));
    void ask('drafts', drafts, (answer) => (waiting = answer));
  };
  onMount(() => {
    load();
    // Once the router has put the page at its top. On a phone, the steps someone asked for may be further down than they can see.
    queueMicrotask(() => {
      const summary = card?.querySelector('details[open] > summary');
      if (scrollY || !summary) return;
      if (summary.getBoundingClientRect().bottom > innerHeight - 200) card!.scrollIntoView({ block: 'start' });
    });
  });

  async function remove(close: () => void) {
    if (doing || !leaving) return;
    const { id } = leaving;
    doing = true;
    problem = '';
    try {
      await disconnect(id);
    } catch (error) {
      const status = (error as { status?: number })?.status;
      if (status !== 404 && status !== 410) {
        doing = false;
        problem = navigator.onLine ? 'We couldn’t confirm the disconnect. Try again.' : 'You’re offline. Connect and try again.';
        if (status === 401) void account.check();
        return;
      }
    }
    doing = false;
    apps = apps?.filter((app) => app.id !== id) ?? null;
    notice.show('Connection removed.');
    close();
  }
</script>

<!-- They may have just connected something, or sent a draft, in another tab. -->
<svelte:document onvisibilitychange={() => !document.hidden && load()} />
<svelte:window ononline={() => { offline = false; load(); }} onoffline={() => (offline = true)} />

{#snippet missing(what: 'apps' | 'drafts')}
  <div class="card">
    {#if !tried[what]}<p class="soft late" role="status">Loading…</p>
    {:else}
      <p class="line" role="alert"><b>{offline ? `Go online to load your ${what}.` : `We couldn’t load your ${what}.`}</b></p>
      <div class="row"><button class="btn on-raised" aria-disabled={asking[what]} onclick={load}>Try again</button></div>
    {/if}
  </div>
{/snippet}

<main class="wrap">
  <header>
    <!-- Drafts that wait are further down. The way there has a place kept for it, so nothing moves once they're known. -->
    <div class="ways">
      {#if library.languages.length}<button class="btn small quiet back" onclick={() => router.leave('#/settings')}><ArrowLeft />Settings</button>{/if}
      {#if pending?.length}<button class="btn small waiting" onclick={() => { heading?.scrollIntoView({ block: 'start' }); heading?.focus({ preventScroll: true }); }}>Lesson drafts <span class="nums">{pending.length}</span></button>{/if}
    </div>
    <h1 tabindex="-1">Connected apps</h1>
    <p class="lead">{guide.appIntro}</p>
  </header>

  <section class="setting" aria-labelledby="set-up">
    <div class="about"><h2 id="set-up">{guide.setupHeading}</h2><p>{guide.permissions}</p></div>
    <div class="card" bind:this={card}>
      <div class="address"><p class="soft small">{guide.addressLabel}</p><Copy text="{location.origin}/api/mcp" label={guide.copyAddress} /></div>
      <ul class="folds" aria-label={guide.chooseApp}>
        {#each providers as { id, name, steps, link } (id)}
          <li>
            <details open={router.query.get('app') === id}>
              <summary><span>{name}</span><ChevronDown /></summary>
              <div class="inside">
                <ol>{#each steps as step (step)}<li>{step}</li>{/each}</ol>
                {#if link}<a class="btn small on-raised" href={link.href} target="_blank" rel="noopener">{link.label}<ArrowUpRight /></a>{/if}
              </div>
            </details>
          </li>
        {/each}
      </ul>
      <p class="soft small">{guide.sync}</p>
    </div>
  </section>

  <section aria-labelledby="try">
    <div class="about"><h2 id="try">{guide.tryLabel}</h2></div>
    <div class="card">
      <Copy prose text={guide.tryPrompt} label={guide.copyPrompt} />
      <ul class="folds" aria-labelledby="try">
        {#each EXAMPLES as [what, text] (what)}
          <li><details><summary><span>{what}</span><ChevronDown /></summary><div class="inside"><Copy prose {text} label={guide.copyPrompt} /></div></details></li>
        {/each}
      </ul>
    </div>
  </section>

  <section aria-labelledby="drafts">
    <div class="about"><h2 id="drafts" tabindex="-1" bind:this={heading}>Lesson drafts</h2><p>Drafts expire after 7 days. They’re stored online even when sync is paused.</p></div>
    {#if !pending}{@render missing('drafts')}
    {:else if !pending.length}<div class="card"><p class="soft">No drafts to review.</p></div>
    {:else}
      <ul class="card list">
        {#each pending as draft (draft.id)}
          <li>
            <div class="what"><b dir="auto">{draft.title}</b><span class="soft small">{many(draft.count, 'item')} in <bdi>{draft.language}</bdi><span class="until">Expires {soon.format(draft.expiresAt)}</span></span></div>
            <a class="btn small on-raised" href={path(`draft/${draft.id}`)}>Review draft<span class="hidden">{draft.title}</span></a>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section aria-labelledby="apps">
    <div class="about"><h2 id="apps">Your apps</h2><p>If an app stops working, remove Glean from that app and add it again.</p></div>
    {#if !apps}{@render missing('apps')}
    {:else if !apps.length}<div class="card"><p class="soft">No apps connected.</p></div>
    {:else}
      <ul class="card list">
        {#each apps as app (app.id)}
          <li>
            <div class="what"><b><bdi>{named(app.client)}</bdi></b><span class="soft small">{app.redirectOrigin}</span><span class="soft small">Connected {since.format(app.createdAt)}</span></div>
            <button class="btn small quiet" onclick={() => { problem = ''; leaving = app; }}>Disconnect<span class="hidden">{named(app.client)}</span></button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
</main>

{#if leaving}
  <Sheet title="Disconnect {named(leaving.client)}?" onclose={() => (leaving = null)}>
    <p>This closes one connection. Other connections stay active. Disconnecting won’t undo changes or remove downloaded files.</p>
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
    {#snippet foot(close)}
      <button class="btn quiet" onclick={close}>Stay connected</button>
      <button class="btn primary" aria-disabled={doing} onclick={() => remove(close)}>{doing ? 'Disconnecting…' : 'Disconnect'}</button>
    {/snippet}
  </Sheet>
{/if}

<style>
  main { display: grid; gap: 44px; padding-block: clamp(12px, var(--short) * 0.025, 28px) 120px; }
  header { display: grid; justify-items: start; gap: 10px; }
  .ways { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; min-height: 40px; margin-bottom: 6px; }
  .back { margin-left: -13px; color: var(--ink-2); }
  .waiting { margin-left: auto; }
  h2 { scroll-margin-top: 24px; }
  .lead { max-width: 52ch; color: var(--ink-2); }
  section { display: grid; grid-template-columns: minmax(0, 4fr) minmax(0, 7fr); gap: 16px clamp(24px, 5vw, 72px); align-items: start; }
  .about { display: grid; gap: 6px; padding-top: 4px; }
  .about p { color: var(--ink-2); max-width: 38ch; }
  .card { display: grid; gap: 16px; padding: 24px 26px; border-radius: 28px; background: var(--raised); }
  .list { gap: 0; padding-block: 10px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; }
  .setting .card { scroll-margin-top: 16px; }
  .address { display: grid; gap: 8px; }
  .folds:last-child { margin-bottom: -10px; }
  .folds > li + li { border-top: 1px solid var(--line); }
  summary { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 52px; padding: 10px 12px; margin-inline: -12px; border-radius: var(--round); font-weight: 550; list-style: none; user-select: none; touch-action: manipulation; }
  summary::-webkit-details-marker { display: none; }
  summary :global(svg) { width: 20px; height: 20px; color: var(--ink-2); transition: rotate 0.2s var(--settle); }
  details[open] > summary :global(svg) { rotate: 180deg; }
  summary:focus-visible { outline-offset: -3px; }
  .inside { display: grid; justify-items: start; gap: 16px; padding: 2px 0 18px; }
  .inside a { white-space: normal; }
  .inside > :global(div) { width: 100%; }
  details[open] > .inside { animation: appear 0.2s ease-out; }
  ol { display: grid; gap: 10px; padding-left: 1.6em; list-style: decimal; max-width: 60ch; }
  ol li { padding-left: 0.3em; overflow-wrap: anywhere; }
  ol li::marker { color: var(--ink-2); font-variant-numeric: tabular-nums; }
  @media (hover: hover) { summary:hover { background: rgb(28 26 24 / 0.04); } }
  .problem { margin-top: 12px; font-weight: 550; }
  .list li { display: flex; align-items: center; justify-content: space-between; gap: 12px 20px; padding-block: 14px; }
  .list li + li { border-top: 1px solid var(--line); }
  .list li .btn { flex: none; }
  .what { display: grid; gap: 2px; line-height: 1.35; overflow-wrap: anywhere; }
  .until { white-space: nowrap; }
  .until::before { content: '·'; margin-inline: 0.5em; }
  .list li .quiet { margin-right: -12px; }
  .late { animation: appear 0.3s 0.6s backwards; }
  @media (max-width: 820px) { section { grid-template-columns: minmax(0, 1fr); } main { gap: 34px; } .card { padding: 20px; } .list { padding-block: 6px; } }
  /* The address and the steps come first on a phone, so whatever was asked for in Settings is on its first screen. */
  @media (max-width: 820px) { .setting .about { display: contents; } .setting .about p { order: 1; max-width: none; } }
  @media (max-width: 480px) { .until { display: block; white-space: normal; } .until::before { content: none; } }
</style>
