<script lang="ts">
  import { RotateCw } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import Blank from './components/Blank.svelte';
  import Messages from './components/Messages.svelte';
  import Top from './components/Top.svelte';
  import { account } from './lib/account.svelte';
  import { currentLanguage } from './lib/current.svelte';
  import { immerseCopy } from './lib/immerse-copy';
  import { library } from './lib/library.svelte';
  import { attempt, notice } from './lib/notice.svelte';
  import { offline } from './lib/offline.svelte';
  import { player } from './lib/player.svelte';
  import { prefs } from './lib/prefs.svelte';
  import { recorder } from './lib/recorder.svelte';
  import { forgetReview } from './lib/reviewing';
  import { lessonPath, router, type Route } from './lib/route.svelte';
  import Activity from './views/Activity.svelte';
  import Connect from './views/Connect.svelte';
  import Connections from './views/Connections.svelte';
  import Draft from './views/Draft.svelte';
  import Earlier from './views/Earlier.svelte';
  import Home from './views/Home.svelte';
  import Import from './views/Import.svelte';
  import Lesson from './views/Lesson.svelte';
  import Library from './views/Library.svelte';
  import NewLesson from './views/NewLesson.svelte';
  import Settings from './views/Settings.svelte';
  import SignIn from './views/SignIn.svelte';
  import Welcome from './views/Welcome.svelte';

  const route = $derived(router.route);
  const wanted = $derived(route.name === 'lesson' ? route.id : route.name === 'activity' ? route.lesson : undefined);
  const lesson = $derived(wanted ? library.lesson(wanted) : undefined);
  const language = $derived((lesson && library.language(lesson.languageId)) ?? currentLanguage());

  /** The sample is made the first time someone asks for it, and is a lesson like any other from then on. */
  const elsewhere = (route: Route) => {
    if (route.name !== 'sample') return;
    const { activity } = route;
    return async () => {
      const id = await attempt(() => library.openSample());
      return id ? lessonPath(id, activity) : '#/';
    };
  };
  // Until someone is signed in, the address only says where they'll go afterwards.
  router.elsewhere = (route) => (account.place === 'in' ? elsewhere(route) : undefined);
  account.arriving = async () => {
    const find = elsewhere(router.route);
    if (find) router.refine(await find());
  };
  void account.start();
  void offline.start();

  $effect(() => {
    if (account.place !== 'in') return;
    void recorder.recover().catch(() => {});
    void library.emptyTrash(60_000).catch(() => {});
  });

  // Nobody is cut off in the middle of a recording, or loses one that's only in memory.
  // When it's just that a session has run out, an activity can be finished as well.
  const loose = $derived(recorder.busy || !!recorder.rescued?.sound);
  const occupied = $derived(loose || (account.closing === 'ended' && route.name === 'activity'));
  $effect(() => {
    if (account.closing && !occupied) untrack(() => void account.close());
  });

  /** A page the browser keeps to go back to shows nothing until it's known who is signed in by then. */
  const veil = (on: boolean) => (document.documentElement.style.visibility = on ? 'hidden' : '');
  const returned = (event: PageTransitionEvent) => event.persisted && void account.look().then(() => veil(!!account.closing && !occupied));

  // Leaving a screen never loses a take: whatever was being recorded is kept.
  router.leaving = () => {
    player.stop();
    void recorder.stop();
  };

  $effect(() => {
    player.rate = prefs.current.rate;
  });
  // The lesson last opened is the one to come back to.
  $effect(() => {
    if (!lesson) return;
    const { id, languageId } = lesson;
    untrack(() => {
      if (prefs.current.language !== languageId || prefs.current.opened[languageId] !== id) prefs.set({ language: languageId, opened: { ...prefs.current.opened, [languageId]: id } });
    });
  });

  // Changes to a draft wait for someone who has to sign in again, but not past signing out.
  $effect(() => {
    if (account.closing && account.closing !== 'ended') forgetReview();
  });
  const PLACES: Partial<Record<Route['name'], string>> = { connections: 'Connected apps', connect: 'Connect an app', draft: 'Review draft', import: immerseCopy.title };

  function hidden() {
    if (!document.hidden || account.place !== 'in') return;
    void prefs.save();
    // A story may go on while someone looks something up. A single word was probably forgotten.
    if (recorder.target?.itemId) void recorder.stop();
  }
</script>

<svelte:head><title>{lesson ? `${lesson.title} · Glean` : account.place === 'out' ? 'Sign in · Glean' : PLACES[route.name] ? `${PLACES[route.name]} · Glean` : 'Glean'}</title></svelte:head>
<svelte:window onbeforeunload={(event) => loose && event.preventDefault()} onpagehide={(event) => event.persisted && veil(true)} onpageshow={returned} />
<svelte:document onvisibilitychange={hidden} onclickcapture={() => player.unlock()} />

{#if account.place === 'broken'}
  <main class="wrap room">
    <Blank title="Glean can’t open its library">Allow site storage and reload Glean. If you’re in a private window, try a regular one.{#snippet actions()}<button class="btn primary" onclick={() => location.reload()}><RotateCw />Reload</button>{/snippet}</Blank>
  </main>
{:else if account.place === 'out'}
  <SignIn />
{:else if account.place === 'asking'}
  <Earlier />
{:else if account.place === 'joining'}
  <main class="wrap room late"><Blank title="Bringing your lessons together">Keep Glean open while it adds your earlier lessons.</Blank></main>
{:else if account.place === 'in'}
  <!-- One and the same settings before and after a first backup is restored, so what it says about that stays. -->
  {#if route.name === 'settings'}
    <Top bare={!language} /><Settings />
  {:else if route.name === 'connections'}
    <!-- A link from a chat app leads where it says, even with an empty library. -->
    <Top bare={!language} /><Connections />
  {:else if route.name === 'import'}
    <!-- One thing to finish or go back from, with the bottom of a phone's screen left for that. -->
    <Top bare /><Import />
  {:else if route.name === 'connect'}
    {#key route.id}<Connect id={route.id} />{/key}
  {:else if route.name === 'draft'}
    {#key route.id}<Draft id={route.id} />{/key}
  {:else if !language}
    <Welcome />
  {:else if wanted && !lesson}
    <Top /><main class="wrap room"><h1 class="hidden" tabindex="-1">Lesson not found</h1><Blank title="That lesson isn’t on this device">If you made this lesson on another device, check that sync is on in both places. If you deleted it, try restoring a backup.{#snippet actions()}<a class="btn primary" href="#/">Your lessons</a><a class="btn" href="#/settings">Restore a backup</a>{/snippet}</Blank></main>
  {:else if route.name === 'activity'}
    {#key `${route.activity}/${route.lesson}`}<Activity activity={route.activity} {lesson} {language} />{/key}
  {:else if lesson}
    {#key lesson.id}<Lesson {lesson} />{/key}
  {:else}
    <Top />
    {#if route.name === 'library'}{#key language.id}<Library {language} />{/key}
    {:else if route.name === 'new'}<NewLesson {language} />
    {:else}{#key language.id}<Home {language} />{/key}{/if}
  {/if}
{/if}

{#if !notice.sheets}<Messages />{/if}

<style>
  .room { flex: 1; display: flex; flex-direction: column; }
  /* Usually over before there's anything to read. */
  .late { animation: appear 0.3s 0.6s backwards; }
</style>
