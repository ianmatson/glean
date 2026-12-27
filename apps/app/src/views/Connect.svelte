<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import Front from '../components/Front.svelte';
  import { account } from '../lib/account.svelte';
  import { decide, requestInfo } from '../lib/assistant';
  import { leadsTo, named } from '../lib/client';
  import { arrived } from '../lib/route.svelte';

  /** An app asks to send drafts. Says exactly who gets the answer and what they could do with it, and waits for a yes or a no. */
  let { id }: { id: string } = $props();
  let asked = $state.raw<{ client: string; redirectOrigin: string } | null>(null);
  let gone = $state(false);
  let problem = $state('');
  let doing = $state<'' | 'loading' | 'allowing' | 'refusing'>('');
  /** Where the answer goes. An app on this device may open without this page going away. */
  let onward = $state('');
  let stayed = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(timer));
  const client = $derived(asked ? named(asked.client) : '');

  function wrong(error: unknown) {
    const status = (error as { status?: number })?.status;
    if (status === 404 || status === 409 || status === 410) gone = true;
    else problem = navigator.onLine ? 'We couldn’t reach Glean. Check your connection and try again.' : 'You’re offline. Connect and try again.';
    if (status === 401) void account.check();
  }

  async function load() {
    if (doing) return;
    doing = 'loading';
    problem = '';
    try {
      asked = await requestInfo(id);
      // Nobody should agree to anything without seeing whose library it's for.
      if (!account.email) {
        void account.check();
        for (let i = 0; i < 80 && !account.email; i++) await new Promise((resolve) => setTimeout(resolve, 100));
        if (!account.email) throw new Error('Unknown account');
      }
    } catch (error) {
      wrong(error);
    }
    doing = '';
  }
  onMount(() => void load());
  $effect(() => {
    if (gone || problem || (asked && account.email)) void arrived();
  });

  async function answer(allow: boolean) {
    if (doing || onward || !asked) return;
    doing = allow ? 'allowing' : 'refusing';
    problem = '';
    try {
      const to = await decide(id, allow);
      if (!leadsTo(to, asked.redirectOrigin)) throw new Error('Unexpected address');
      onward = to;
      timer = setTimeout(() => (stayed = true), 2500);
      location.replace(to);
    } catch (error) {
      wrong(error);
      doing = '';
    }
  }
</script>

<Front>
  {#if gone}
    <h1 tabindex="-1">This request has expired</h1>
    <p class="lead">Start again in your chat app.</p>
    <div class="choices"><a class="btn" href="#/">Open Glean</a></div>
  {:else if asked && account.email}
    <h1 tabindex="-1" class={{ long: client.length > 16 }}>Connect <bdi>{client}</bdi> to Glean?</h1>
    <dl>
      <div><dt>You’ll return to</dt><dd class="origin">{asked.redirectOrigin}</dd></div>
      <div><dt>Signed in as</dt><dd>{account.email}</dd></div>
    </dl>
    <p class="lead">This app can send you lesson drafts. It can’t read or change your library. You decide which drafts to add.</p>
    {#if stayed}
      <div class="choices"><button class="btn primary" onclick={() => location.replace(onward)}>Return to your chat app</button></div>
    {:else}
      <div class="choices">
        <button class="btn primary" aria-disabled={!!doing} onclick={() => answer(true)}>{doing === 'allowing' ? 'Connecting…' : 'Connect'}</button>
        <button class="btn" aria-disabled={!!doing} onclick={() => answer(false)}>{doing === 'refusing' ? 'Canceling…' : 'Cancel'}</button>
      </div>
    {/if}
    {#if problem}<p class="problem" role="alert">{problem}</p>{:else}<p class="soft small">Connect only if you recognize this address.</p>{/if}
  {:else}
    <h1 tabindex="-1">Connect to Glean</h1>
    {#if problem}
      <p class="lead" role="alert">{problem}</p>
      <div class="choices"><button class="btn primary" onclick={load}>Try again</button></div>
    {:else}<p class="lead late" role="status">Loading…</p>{/if}
  {/if}
  {#snippet foot()}{#if !gone}<p>You can disconnect apps in Settings.</p>{/if}{/snippet}
</Front>

<style>
  h1 { overflow-wrap: anywhere; }
  .long { font-size: clamp(2rem, 1.2rem + 2.4vw, 3.25rem) !important; line-height: 1.04 !important; }
  dl { border-radius: 24px; background: var(--raised); }
  dl > div { display: grid; gap: 1px; padding: 16px 24px; line-height: 1.35; }
  dl > div + div { border-top: 1px solid var(--line); }
  dt { color: var(--ink-2); font-size: 0.9375rem; }
  dd { font-weight: 550; overflow-wrap: anywhere; }
  .origin { font-size: clamp(1.25rem, 1.1rem + 0.7vw, 1.5rem); font-weight: 600; letter-spacing: -0.02em; line-height: 1.25; }
  .choices { display: flex; flex-wrap: wrap; gap: 10px; }
  .choices .btn { min-height: 56px; padding-inline: 32px; border-radius: 28px; }
  .problem { font-weight: 550; }
  .late { animation: appear 0.3s 0.6s backwards; }
  @media (max-width: 480px) { .choices .btn { flex: 1; } dl > div { padding: 13px 20px; } }
</style>
