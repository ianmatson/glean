<script lang="ts">
  import { ArrowLeft } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import Blank from '../components/Blank.svelte';
  import Review from '../components/Review.svelte';
  import { account } from '../lib/account.svelte';
  import { draft as fetchDraft } from '../lib/assistant';
  import type { Draft } from '../lib/draft';
  import { library } from '../lib/library.svelte';
  import { forgetReview } from '../lib/reviewing';
  import { arrived, lessonPath, router } from '../lib/route.svelte';

  /** A lesson someone's chat app suggested. Nothing in it is theirs until they add it. */
  let { id }: { id: string } = $props();
  let draft = $state.raw<Draft | null>(null);
  let now = $state<'loading' | 'here' | 'added' | 'gone' | 'trouble'>('loading');
  /** Its lesson appears a moment before the screen moves on to it. */
  let saving = $state(false);
  let offline = $state(!navigator.onLine);
  // It may have come from another device by now, and what's in the library is what counts.
  const lesson = $derived(library.lesson(id));
  const shown = $derived(lesson && !saving ? 'added' : now);
  const TITLES = { loading: 'Review draft', here: 'Review draft', added: 'You’ve already added this lesson', gone: 'This draft is no longer available', trouble: 'We couldn’t load this draft' };

  async function load() {
    if (now === 'loading' && draft) return;
    now = 'loading';
    try {
      draft = await fetchDraft(id);
      now = draft ? 'here' : 'added';
    } catch (error) {
      const status = (error as { status?: number })?.status;
      now = status === 404 || status === 410 ? 'gone' : 'trouble';
      if (status === 401) void account.check();
    }
    if (now === 'added' || now === 'gone') forgetReview(id);
  }
  // Asked even if the lesson is here, so the server hears of it when it missed that before.
  onMount(() => void load());
  $effect(() => {
    if (shown) void arrived();
  });
</script>

<svelte:window ononline={() => { offline = false; if (shown === 'trouble') void load(); }} onoffline={() => (offline = true)} />

{#if shown === 'here' && draft}
  <Review {draft} bind:saving ongone={() => { forgetReview(id); now = 'gone'; }} />
{:else}
  <main class="wrap">
    <button class="round filled" aria-label="Back to connected apps" onclick={() => router.leave('#/connections')}><ArrowLeft /></button>
    <h1 class="hidden" tabindex="-1">{TITLES[shown]}</h1>
    {#if shown === 'loading'}<p class="soft late" role="status">Loading…</p>
    {:else if shown === 'added'}
      <Blank title={TITLES.added}>{#if !lesson}If you added it on another device, check that sync is on in both places.{:else}<bdi>{lesson.title}</bdi>{/if}{#snippet actions()}{#if lesson}<a class="btn primary" href={lessonPath(id)}>Open lesson</a>{:else}<a class="btn primary" href="#/">Your lessons</a><a class="btn" href="#/settings">Sync settings</a>{/if}{/snippet}</Blank>
    {:else if shown === 'gone'}
      <Blank title={TITLES.gone}>Drafts expire after 7 days.{#snippet actions()}<a class="btn primary" href="#/connections">Lesson drafts</a>{/snippet}</Blank>
    {:else}
      <Blank title={offline ? 'Go online to load your drafts' : TITLES.trouble}>{#snippet actions()}<button class="btn primary" onclick={load}>Try again</button>{/snippet}</Blank>
    {/if}
  </main>
{/if}

<style>
  main { flex: 1; display: flex; flex-direction: column; align-items: stretch; padding-block: calc(18px + env(safe-area-inset-top)) 40px; }
  .round { align-self: start; }
  .late { padding-top: 32px; animation: appear 0.3s 0.6s backwards; }
</style>
