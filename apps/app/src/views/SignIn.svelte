<script lang="ts">
  import { ArrowRight } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import { guide } from '../../../../packages/connection-guide/copy';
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

  const GLEAN = 'Sign in to Glean';
  const HELLO = {
    out: { title: 'You’re signed out', lead: 'Sign in with the same email to reopen your library.' },
    ended: { title: 'Sign in again', lead: 'Your session expired. Your lessons are still on this device.' },
    someone: { title: 'Welcome back', lead: 'Use the same email to open your library.' },
    earlier: { title: 'Your lessons are still here', lead: 'Sign in to add the lessons you made on this device to your account.' },
    sample: { title: GLEAN, lead: 'Sign in to try a lesson with six photos and recordings in Indonesian.' },
    nobody: { title: GLEAN, lead: 'Record a lesson with someone who speaks the language you’re learning. Practice with the recordings offline.' },
  };
  // Settled when it opens, so it doesn't change under someone who is already typing.
  const why = account.closed === 'out' || account.closed === 'ended' ? account.closed : account.seen;
  const { title, lead: usual } = HELLO[why === 'nobody' && router.route.name === 'sample' ? 'sample' : why];
  /** Someone sent here by another app, or to connect one, should see that they're still on the way. */
  const on = { connect: 'connect your app', draft: 'review your draft', connections: guide.signInPurpose }[router.route.name as string];
  const lead = !on || (why !== 'nobody' && why !== 'someone') ? usual : why === 'someone' ? `Use the same email to ${on}.` : `Sign in to ${on}.`;

  onMount(() => {
    // A mouse means a keyboard is likely at hand. A phone's would only cover what there is to read.
    if (matchMedia('(hover: hover) and (pointer: fine)').matches) field?.focus({ preventScroll: true });
    const timer = setInterval(() => (now = Date.now()), 500);
    return () => clearInterval(timer);
  });

  const inWhile = (seconds: number) => (seconds < 120 ? clock(seconds) : seconds < 5400 ? `about ${Math.round(seconds / 60)} minutes` : `about ${Math.round(seconds / 3600)} hours`);

  function explain(error: unknown): string {
    const reason = error instanceof ApiError ? error.problem : 'unavailable';
    if (reason === 'invalid_email') return 'Enter a valid email address.';
    if (reason === 'unreachable') return 'Can’t reach Glean. Check your connection and try again.';
    if (reason === 'rate_limited') return doing === 'again' ? 'Too many codes have been sent. The newest one still works.' : 'Too many attempts. Try again in a minute.';
    if (reason === 'invalid_code') return 'Incorrect code. Try the one in your latest email.';
    return step === 'email' ? 'We couldn’t send the code. Try again in a minute.' : 'We couldn’t sign you in. Try again in a minute.';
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
      problem = email.trim() ? 'Enter a valid email address.' : 'Enter your email address first.';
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
    news = 'We sent a new code. Only the newest one works.';
    field?.focus();
  });

  /** One that has only just been sent, perhaps before this tab was closed. */
  function have() {
    account.remember({ email: email.trim().toLowerCase(), at: Date.now(), next: until, tries: 0 });
    void toCode();
    news = 'Use the browser where you requested the code.';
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
          <p role="alert">{@render said(left > 120 ? 'Too many codes have been sent.' : 'We just sent a code.')}<span aria-live="off">You can get another in {inWhile(left)}.</span></p>
          <button type="button" class="link" onclick={have}>Enter a code you already have</button>
        {:else if problem}<p role="alert">{@render said(problem)}</p>
        {:else}<p class="soft">{@render said(offline ? 'You’re offline. Connect to sign in.' : 'We’ll email you a six-digit code.')}</p>{/if}
      </div>
    </form>
  {:else if sent}
    <h1 tabindex="-1">Check your email</h1>
    <p class="lead" id="where">We sent a code to <b>{#if sent.email.length > 30}{sent.email.split('@')[0]}<wbr />@{sent.email.split('@')[1]}{:else}{sent.email}{/if}</b>. <span>It expires in 10 minutes.</span></p>
    <form novalidate onsubmit={(event) => { event.preventDefault(); enter(); }}>
      <label for="code">Six-digit code</label>
      <div class="entry">
        <input id="code" class="nums code" bind:this={field} value={code} data-start name="code" inputmode="numeric" autocomplete="one-time-code" enterkeyhint="go" aria-describedby="where note" aria-invalid={!!problem} oninput={(event) => typed(event.currentTarget)} />
        <button class="btn primary" aria-disabled={slow || spent}>{slow && doing === 'entering' ? 'Signing in…' : 'Sign in'}</button>
      </div>
      <div class="note small" id="note">
        {#if spent}<p role="alert">{@render said(`${sent.tries >= CODE_TRIES ? 'Too many attempts.' : 'That code expired.'}${left > 0 ? '' : ' Send a new one.'}`)}</p>
        {:else if problem}<p role="alert">{@render said(problem)}</p>
        {:else if news}<p role="status">{@render said(news)}</p>
        {:else}<p class="soft">{@render said('No email yet? Check your spam folder.')}</p>{/if}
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
  {#snippet foot()}<p>New devices sync photos and recordings by default. You can pause sync in Settings.</p><a href="https://glean.ianm.app/">About Glean</a>{/snippet}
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
