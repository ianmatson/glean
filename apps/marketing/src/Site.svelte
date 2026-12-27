<script lang="ts">
  import { onMount } from 'svelte';
  import { APP_URL, appUrl } from './app-url';
  import Begin from './Begin.svelte';
  import Hero from './Hero.svelte';
  import Practice from './Practice.svelte';
  import Routine from './Routine.svelte';
  import Spelling from './Spelling.svelte';
  import Story from './Story.svelte';
  import Table from './Table.svelte';
  import { voice } from './voice.svelte';
  import Wordmark from './Wordmark.svelte';
  import Yours from './Yours.svelte';

  let app = $state(APP_URL);
  onMount(() => { app = appUrl(location); });
</script>

<!-- Nobody goes on talking after you leave. -->
<svelte:window onpagehide={() => voice.stop()} />

<header>
  <a class="home" href="/"><Wordmark /></a>
  <a class="pill" href={app}>Open Glean</a>
</header>

<main>
  <Hero {app} />
  <Table />
  <Practice />
  <Routine />
  <Story />
  <Spelling />
  <Yours />
  <Begin {app} />
</main>

<footer>
  <Wordmark still />
  <nav aria-label="About this site">
    <a href="/demo/credits.txt">Credits</a>
    <a href="/licenses.txt">Licenses</a>
  </nav>
</footer>

<p class={['notice', { shown: voice.failed }]} role="status">{voice.failed ? 'That sound didn’t load. Press it again.' : ''}</p>

<style>
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: var(--header);
    padding: 0 var(--edge);
  }
  .home { width: 92px; margin: -10px 0; padding: 10px 0; border-radius: 4px; }
  .pill { min-height: 44px; padding: 0 18px; font-size: 15px; }

  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 24px;
    padding: 36px var(--edge) 44px;
  }
  footer :global(.wordmark) { width: 76px; }
  nav { display: flex; gap: 8px; margin-right: -12px; }
  nav a { padding: 12px; border-radius: 8px; color: var(--ink-2); font-size: 15px; text-decoration: none; }
  @media (hover: hover) {
    nav a:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 4px; }
  }

  .notice {
    position: fixed;
    bottom: 24px;
    left: 50%;
    z-index: 3;
    padding: 14px 22px;
    border-radius: 99px;
    background: var(--ink);
    outline: 3px solid var(--paper); /* it can come up over a dark section */
    color: var(--paper);
    font-size: 15px;
    white-space: nowrap;
    opacity: 0;
    visibility: hidden;
    translate: -50% 12px;
    transition: opacity 140ms ease-out, translate var(--settle), visibility 0s 140ms;
  }
  .notice.shown { opacity: 1; visibility: visible; translate: -50% 0; transition-delay: 0s; }
</style>
