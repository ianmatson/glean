<script lang="ts">
  import { untrack } from 'svelte';
  import Blank from '../components/Blank.svelte';
  import Session from '../components/Session.svelte';
  import { lessonPool, libraryPool } from '../lib/pool';
  import { lessonPath, router, type Activity } from '../lib/route.svelte';
  import type { Language, Lesson } from '../lib/types';
  import Check from './activity/Check.svelte';
  import Compare from './activity/Compare.svelte';
  import Listen from './activity/Listen.svelte';
  import Quiz from './activity/Quiz.svelte';
  import Recording from './activity/Record.svelte';
  import Review from './activity/Review.svelte';
  import Table from './activity/Table.svelte';

  /** Finds what to work through: one lesson, or whatever the library was showing. */
  let { activity, lesson, language }: { activity: Activity; lesson?: Lesson; language: Language } = $props();
  const query = untrack(() => router.query);
  const pool = $derived(lesson ? lessonPool(lesson, query) : libraryPool(language, query));
  const NAMES: Record<Activity, string> = { table: 'Table', record: 'Record', check: 'Check', review: 'Review', quiz: 'Quiz', compare: 'Compare', listen: 'Listen' };

  /** Decided once, on the way in: a set that shrinks as someone works through it is still theirs to finish. */
  const missing = untrack(() => {
    if (activity === 'table') return pool.items.length ? '' : 'pictures';
    if (activity === 'record') return pool.items.length || (pool.pass && pool.lesson) ? '' : 'items';
    if (activity === 'check') return pool.items.some((item) => item.expression) || pool.heard.length || (lesson?.level === 'stories') ? '' : 'words';
    if (activity === 'compare' && pool.heard.length === 1) return 'another';
    return pool.heard.length ? '' : 'sound';
  });
  const WHY = {
    pictures: ['The table is empty', 'Add a few pictures or expressions first. Two are enough to begin.'],
    items: ['Nothing to record yet', 'Add a few pictures or expressions first. Two are enough to begin.'],
    words: ['Nothing to check yet', 'Write down what you hear, any way that helps. Your speaker can tell you if it’s right.'],
    sound: ['Nothing recorded yet', 'Record what your speaker says, or import a sound, and it will be here to practice with.'],
    another: ['Comparing needs two recordings', 'With one more, you can go back and forth between them.'],
  };
</script>

{#if missing}
  <Session title={NAMES[activity]} back={pool.back}>
    <Blank title={WHY[missing][0]!}>
      {WHY[missing][1]}
      {#snippet actions()}
        {#if missing === 'sound' && lesson && pool.items.length}<a class="btn primary" href={lessonPath(lesson.id, 'record', { pass: pool.pass })}>Record</a><a class="btn" href={pool.back}>Go back</a>
        {:else}<a class="btn primary" href={pool.back}>Go back</a>{/if}
      {/snippet}
    </Blank>
  </Session>
{:else if activity === 'table'}<Table {pool} />
{:else if activity === 'record'}<Recording {pool} />
{:else if activity === 'check'}<Check {pool} />
{:else if activity === 'review'}<Review {pool} />
{:else if activity === 'quiz'}<Quiz {pool} />
{:else if activity === 'compare'}<Compare {pool} />
{:else}<Listen {pool} />{/if}
