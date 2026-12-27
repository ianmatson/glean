<script lang="ts">
  import { ArrowLeft } from '@lucide/svelte';
  import { onMount } from 'svelte';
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
  /** Until it's known what's here, so the page is put together once and then holds still. */
  let settled = $state(false);
  let asking = $state(false);
  let offline = $state(!navigator.onLine);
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

  async function load() {
    if (asking) return;
    asking = true;
    const [theirs, sent] = await Promise.allSettled([connections(), drafts()]);
    // What was there a moment ago is better than nothing.
    if (theirs.status === 'fulfilled') apps = theirs.value;
    if (sent.status === 'fulfilled') waiting = sent.value;
    if ([theirs, sent].some((answer) => answer.status === 'rejected' && (answer.reason as { status?: number })?.status === 401)) void account.check();
    asking = false;
    settled = true;
  }
  onMount(() => void load());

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
<svelte:document onvisibilitychange={() => !document.hidden && void load()} />
<svelte:window ononline={() => { offline = false; void load(); }} onoffline={() => (offline = true)} />

{#snippet trouble(what: string)}
  <p class="line" role="alert"><b>{offline ? `Go online to load your ${what}.` : `We couldn’t load your ${what}.`}</b></p>
  <div class="row"><button class="btn on-raised" aria-disabled={asking} onclick={load}>Try again</button></div>
{/snippet}

{#snippet inbox()}
  <section aria-labelledby="drafts">
    <div class="about"><h2 id="drafts">Lesson drafts</h2><p>Drafts expire after 7 days. They’re stored online even when sync is paused.</p></div>
    {#if !pending}<div class="card">{@render trouble('drafts')}</div>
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
{/snippet}

<main class="wrap">
  <header>
    {#if library.languages.length}<button class="btn small quiet back" onclick={() => router.leave('#/settings')}><ArrowLeft />Settings</button>{/if}
    <h1 tabindex="-1">Connected apps</h1>
    <p class="lead">Create lessons, practice and manage your library from other apps. You can also build your own.</p>
  </header>

  {#if settled}
    {#if !pending || pending.length || apps?.length}{@render inbox()}{/if}

    <section aria-labelledby="set-up">
      <div class="about"><h2 id="set-up">Set up a connection</h2><p>In your AI app, add a custom MCP server. Paste this address and choose OAuth. Then sign in to Glean and approve access.</p><p>Apps can access material you’ve already synced. Turn on sync to include new work from this device.</p></div>
      <div class="card">
        <Copy text="{location.origin}/api/mcp" label="Copy address" />
        <ul class="examples" aria-label="Things to ask">
          {#each EXAMPLES as [what, text] (what)}<li><p class="soft small">{what}</p><Copy prose {text} label="Copy prompt" /></li>{/each}
        </ul>
      </div>
    </section>

    <section aria-labelledby="apps">
      <div class="about"><h2 id="apps">Your apps</h2><p>If an app stops working, remove Glean from that app and add it again.</p></div>
      {#if !apps}<div class="card">{@render trouble('apps')}</div>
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

    {#if pending && !pending.length && !apps?.length}{@render inbox()}{/if}
  {:else}<p class="soft late" role="status">Loading…</p>{/if}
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
  .back { margin: 0 0 6px -13px; color: var(--ink-2); }
  .lead { max-width: 52ch; color: var(--ink-2); }
  section { display: grid; grid-template-columns: minmax(0, 4fr) minmax(0, 7fr); gap: 16px clamp(24px, 5vw, 72px); align-items: start; }
  .about { display: grid; gap: 6px; padding-top: 4px; }
  .about p { color: var(--ink-2); max-width: 38ch; }
  .card { display: grid; gap: 16px; padding: 24px 26px; border-radius: 28px; background: var(--raised); }
  .list { gap: 0; padding-block: 10px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; }
  .examples { display: grid; gap: 14px; }
  .examples li { display: grid; gap: 6px; }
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
  @media (max-width: 480px) { .until { display: block; white-space: normal; } .until::before { content: none; } }
</style>
