<script lang="ts">
  import { RotateCw, X } from '@lucide/svelte';
  import { tick, untrack } from 'svelte';
  import { library } from './lib/library.svelte';
  import { notice } from './lib/notice.svelte';
  import { offline } from './lib/offline.svelte';
  import { player } from './lib/player.svelte';
  import { recorder } from './lib/recorder.svelte';
  import { router } from './lib/route.svelte';
  import Backup from './views/Backup.svelte';
  import Home from './views/Home.svelte';
  import Lesson from './views/Lesson.svelte';
  import NewLesson from './views/NewLesson.svelte';

  let broken = $state(false);
  const route = $derived(router.current);
  const lesson = $derived(route.name === 'lesson' ? library.lesson(route.id) : undefined);

  library.load().catch(() => (broken = true));
  void offline.start();

  let first = true;
  $effect(() => {
    void route;
    // Leaving a screen keeps the take. Untracked, or starting to record would
    // count as a reason to run this again and stop it.
    untrack(() => {
      player.stop();
      void recorder.stop();
    });
    if (first) return void (first = false);
    window.scrollTo(0, 0);
    void tick().then(() => document.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true }));
  });
</script>

<svelte:head><title>{lesson ? `${lesson.title} · Glean` : 'Glean'}</title></svelte:head>
<svelte:document onvisibilitychange={() => document.hidden && void recorder.stop()} onpointerdown={() => player.unlock()} />

{#if broken}
  <main class="wrap problem"><h1>Glean can’t open its library</h1><p>This browser is blocking storage on this device. Private windows often do. Open Glean in a normal window, then reload.</p><button class="btn main" onclick={() => location.reload()}><RotateCw />Reload</button></main>
{:else if library.ready}
  {#if lesson && route.name === 'lesson'}
    {#key lesson.id}<Lesson {lesson} stage={route.stage} />{/key}
  {:else if route.name === 'new'}<NewLesson />
  {:else if route.name === 'backup'}<Backup />
  {:else}<Home missing={route.name === 'lesson'} />{/if}
{/if}

<div class="messages" aria-live="polite">
  {#if notice.message}<div class="message"><span>{notice.message}</span><button class="btn plain icon" aria-label="Dismiss" onclick={() => notice.clear()}><X /></button></div>{/if}
  {#if player.error}<div class="message"><span>{player.error}</span></div>{/if}
  {#if offline.updateWaiting && recorder.phase === 'idle'}<div class="message"><span>A new version of Glean is ready.</span><button class="btn text" onclick={() => offline.update()}>Reload</button></div>{/if}
</div>

<style>
  .problem { display: grid; gap: 18px; justify-items: start; padding-block: 15vh; max-width: 640px; }
  .messages { position: fixed; z-index: 20; inset: auto 16px calc(16px + env(safe-area-inset-bottom)); display: grid; justify-items: center; gap: 8px; pointer-events: none; }
  .message { display: flex; align-items: center; gap: 12px; max-width: 560px; padding: 8px 12px 8px 24px; min-height: 60px; border-radius: 30px; background: var(--ink); color: var(--paper); pointer-events: auto; }
  .message .btn { color: inherit; }
  .message .text { box-shadow: inset 0 0 0 1.5px var(--paper); }
  .message .text:hover { background: var(--ink-lift) !important; }
  .message :focus-visible { outline-color: var(--paper); }
</style>
