<script lang="ts">
  import { onMount } from 'svelte';
  import { guide } from '../../../packages/connection-guide/copy';
  import { APP_URL, appUrl } from './app-url';
  import Begin from './Begin.svelte';
  import Connect from './Connect.svelte';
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
  <Connect {app} />
  <Begin {app} />
</main>

<footer>
  <Wordmark still />
  <nav aria-label="About this site">
    <a href="#connect">{guide.footerLink}</a>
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
  @media (max-width: 480px) {
    footer { flex-direction: column; align-items: flex-start; gap: 12px; }
    nav { flex-wrap: wrap; gap: 0; margin: 0 -12px; }
  }
  @media (hover: hover) {
    nav a:hover { color: var(--ink); text-decoration: underline; text-underline-offset: 4px; }
  }
</style>
