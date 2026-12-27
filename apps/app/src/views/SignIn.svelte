<script lang="ts">
  import { ArrowRight } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import Front from '../components/Front.svelte';
  import { account, CODE_LIFE, CODE_TRIES } from '../lib/account.svelte';
  import { ApiError } from '../lib/api';
  import { codeIn, looksLikeEmail } from '../lib/code';
  import { clock } from '../lib/files';
  import { router } from '../lib/route.svelte';

  type Step = 'email' | 'code';
  const stepped = (): Step => (account.sent && (history.state as { step?: boolean } | null)?.step ? 'code' : 'email');
  let step = $state<Step>(stepped());
  /** Whatever was sent last. It stays on the screen while the library is being opened. */
  let sent = $state.raw(account.sent);
  $effect.pre(() => {
    if (account.sent) sent = account.sent;
  });
  let email = $state(account.sent?.email ?? '');
  let code = $state('');
  let doing = $state<'' | 'sending' | 'entering' | 'again'>('');
  /** Only said once it's taking long enough to wonder. */
  let slow = $state(false);
  let problem = $state('');
  let news = $state('');
  /** When another code can be asked for, if that was too soon. */
  let until = $state(0);
  let now = $state(Date.now());
  let offline = $state(!navigator.onLine);
  let field = $state<HTMLInputElement>();

  const left = $derived(Math.ceil(((step === 'code' ? (sent?.next ?? 0) : until) - now) / 1000));
  const spent = $derived(!!sent && (sent.tries >= CODE_TRIES || now - sent.at > CODE_LIFE));

  const GLEAN = 'Learn a language from the people who speak it';
  const HELLO = {
    out: { title: 'You’re signed out', lead: 'Your library stays on this device. Sign in with the same email to open it again.' },
    ended: { title: 'Sign in again', lead: 'Glean needs to check that it’s you. Everything you’ve made is still on this device.' },
    someone: { title: 'Welcome back', lead: 'Your library is still on this device. Sign in with the same email to open it.' },
    earlier: { title: 'Your lessons are still here', lead: 'Glean now opens with your email. Sign in once, then add them to your account. After that it works without a connection, as before.' },
    sample: { title: GLEAN, lead: 'Sign in and the sample lesson opens: six everyday things, said by someone who speaks Indonesian.' },
    nobody: { title: GLEAN, lead: 'Lay out some pictures. Listen. Keep what you hear, and practice with the same voices when you’re on your own.' },
  };
  // Settled when it opens, so it doesn't change under someone who is already typing.
  const why = account.closed === 'out' || account.closed === 'ended' ? account.closed : account.seen;
  const { title, lead } = HELLO[why === 'nobody' && router.route.name === 'sample' ? 'sample' : why];

  onMount(() => {
    // A mouse means a keyboard is likely at hand. A phone's would only cover what there is to read.
    if (matchMedia('(hover: hover) and (pointer: fine)').matches) field?.focus({ preventScroll: true });
    const timer = setInterval(() => (now = Date.now()), 500);
    return () => clearInterval(timer);
  });

  const inWhile = (seconds: number) => (seconds < 120 ? clock(seconds) : seconds < 5400 ? `about ${Math.round(seconds / 60)} minutes` : `about ${Math.round(seconds / 3600)} hours`);

  function explain(error: unknown): string {
    const reason = error instanceof ApiError ? error.problem : 'unavailable';
    if (reason === 'invalid_email') return 'That doesn’t look like a whole email address.';
    if (reason === 'unreachable') return 'Glean couldn’t be reached. Check your connection, then try again.';
    if (reason === 'rate_limited') return doing === 'again' ? 'Too many codes have been sent. The newest one still works.' : 'That’s a lot of tries. Wait a minute, then try again.';
    if (reason === 'invalid_code') return 'That isn’t the code. Check the newest email and try again.';
    return step === 'email' ? 'The email couldn’t be sent. Try again in a minute.' : 'Signing in isn’t working right now. Try again in a minute.';
  }

  async function run(what: typeof doing, task: () => Promise<void>) {
    if (doing) return;
    doing = what;
    problem = news = '';
    const timer = setTimeout(() => (slow = true), 500);
    try {
      await task();
    } catch (error) {
      now = Date.now();
      if (step === 'email' && error instanceof ApiError && error.wait) until = now + error.wait * 1000;
      else problem = explain(error);
      field?.focus();
      if (step === 'code') field?.select();
    } finally {
      clearTimeout(timer);
      doing = '';
      slow = false;
    }
  }

  /** The code has a place of its own in the tab's history, so going back is a way to correct the address. */
  const toCode = () => {
    now = Date.now();
    code = problem = news = '';
    router.step();
    return router.turn(() => (step = 'code'));
  };

  function send(event: SubmitEvent) {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!looksLikeEmail(address)) {
      problem = email.trim() ? 'That doesn’t look like a whole email address.' : 'Enter your email address first.';
      return field?.focus();
    }
    // The one that has just been sent is still good.
    if (sent?.email === address && !spent && Date.now() < sent.next) return void toCode();
    void run('sending', async () => {
      await account.send(address);
      until = 0;
      await toCode();
    });
  }

  const again = () => run('again', async () => {
    await account.send(sent!.email);
    now = Date.now();
    code = '';
    news = 'A new code is on its way. Only the newest one works.';
    field?.focus();
  });

  /** One that has only just been sent, perhaps before this tab was closed. */
  function have() {
    account.remember({ email: email.trim().toLowerCase(), at: Date.now(), next: until, tries: 0 });
    void toCode();
    news = 'It only works in the browser where you asked for it.';
  }

  function typed(input: HTMLInputElement) {
    code = input.value = codeIn(input.value);
    problem = news = '';
    if (code.length === 6) enter();
  }

  function enter() {
    if (code.length < 6) {
      problem = 'Enter all six digits.';
      return field?.focus();
    }
    if (!spent) void run('entering', () => account.enter(code));
  }

  function back() {
    const next = stepped();
    // Once someone is in, this step is only being tidied away.
    if (next === step || !account.sent) return;
    code = problem = news = '';
    void router.turn(() => (step = next));
  }
</script>

<!-- Where it doesn't fit on one line, it breaks between sentences. -->
{#snippet said(text: string)}{#each text.split(/(?<=[.?]) /) as sentence}<span>{sentence}</span>{' '}{/each}{/snippet}

<svelte:window onpopstate={back} ononline={() => { offline = false; problem = ''; }} onoffline={() => (offline = true)} />

<Front>
  {#if step === 'email'}
    <h1 tabindex="-1">{title}</h1>
    <p class="lead">{lead}</p>
    <form novalidate onsubmit={send}>
      <label for="email">Your email</label>
      <div class="entry">
        <input id="email" bind:this={field} bind:value={email} type="email" name="email" autocomplete="email" autocapitalize="none" spellcheck="false" enterkeyhint="go" maxlength="254" aria-describedby="note" aria-invalid={!!problem} oninput={() => { problem = ''; until = 0; }} />
        <button class="btn primary" aria-disabled={slow}>{#if slow}Sending…{:else}Continue<ArrowRight />{/if}</button>
      </div>
      <div class="note small" id="note">
        {#if until && left > 0}
          <p role="alert">{@render said(left > 120 ? 'Too many codes have been sent.' : 'A code was asked for less than a minute ago.')}<span aria-live="off">You can get another in {inWhile(left)}.</span></p>
          <button type="button" class="link" onclick={have}>Enter a code you already have</button>
        {:else if problem}<p role="alert">{@render said(problem)}</p>
        {:else}<p class="soft">{@render said(offline ? 'You’re offline. Connect to sign in. After that, Glean works without a connection.' : 'You’ll get a code by email. No password.')}</p>{/if}
      </div>
    </form>
  {:else if sent}
    <h1 tabindex="-1">Check your email</h1>
    <p class="lead" id="where">A six-digit code is on its way to <b>{#if sent.email.length > 30}{sent.email.split('@')[0]}<wbr />@{sent.email.split('@')[1]}{:else}{sent.email}{/if}</b>. <span>It works for ten minutes.</span></p>
    <form novalidate onsubmit={(event) => { event.preventDefault(); enter(); }}>
      <label for="code">Six-digit code</label>
      <div class="entry">
        <input id="code" class="nums code" bind:this={field} value={code} data-start name="code" inputmode="numeric" autocomplete="one-time-code" enterkeyhint="go" aria-describedby="where note" aria-invalid={!!problem} oninput={(event) => typed(event.currentTarget)} />
        <button class="btn primary" aria-disabled={slow || spent}>{slow && doing === 'entering' ? 'Signing in…' : 'Sign in'}</button>
      </div>
      <div class="note small" id="note">
        {#if spent}<p role="alert">{@render said(`${sent.tries >= CODE_TRIES ? 'That code has stopped working after five tries.' : 'That code has run out.'}${left > 0 ? '' : ' Send a new one.'}`)}</p>
        {:else if problem}<p role="alert">{@render said(problem)}</p>
        {:else if news}<p role="status">{@render said(news)}</p>
        {:else}<p class="soft">{@render said('Nothing yet? Give it a minute, then check spam.')}</p>{/if}
      </div>
    </form>
    <div class="others">
      <!-- The time takes the button's place, so nothing moves when it's up. -->
      <span class={['again', { early: left > 0 }]}>
        <button class={['btn small', { primary: spent }]} aria-disabled={slow} onclick={again}>{slow && doing === 'again' ? 'Sending…' : 'Send a new code'}</button>
        {#if left > 0}<span class="soft small nums">New code in {inWhile(left)}</span>{/if}
      </span>
      <button class="btn small quiet other" onclick={() => history.back()}>Use a different email</button>
    </div>
  {/if}
  {#snippet foot()}<p>Lessons and recordings stay on this device.</p><a href="https://glean.ianm.app/">About Glean</a>{/snippet}
</Front>

<style>
  .note { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 14px; min-height: 1.4em; margin-top: 2px; }
  .note > p[role] { font-weight: 550; }
  .note span, .lead span { display: inline-block; }
  .link { margin-block: -10px; padding: 10px 0; text-decoration: underline; text-underline-offset: 0.22em; text-decoration-thickness: 1px; }
  .code { font-size: 1.625rem !important; font-weight: 550; letter-spacing: 0.24em; }
  .others { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .again { display: grid; align-items: center; justify-items: start; }
  .again > * { grid-area: 1 / 1; }
  .early button { visibility: hidden; }
  /* Its label lines up with the edge of the field, on whichever side it lands. */
  @media (max-width: 480px) {
    .others { justify-content: space-between; }
    .other { margin-inline: -16px; }
  }
  /* Unless the edge that shows is its own. */
  @media (forced-colors: active) { .other { margin-inline: 0; } }
</style>
