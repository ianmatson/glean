<script lang="ts">
  import { ArrowRight, Flag, RotateCcw, Volume2, X } from '@lucide/svelte';
  import FlagButton from '../components/FlagButton.svelte';
  import Picture from '../components/Picture.svelte';
  import PlayButton from '../components/PlayButton.svelte';
  import Table from '../components/Table.svelte';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import { player } from '../lib/player.svelte';
  import { buildRound, type Question } from '../lib/quiz';
  import { lessonPath } from '../lib/route.svelte';
  import type { Lesson } from '../lib/types';

  let { lesson }: { lesson: Lesson } = $props();
  const items = $derived(library.itemsOf(lesson.id));
  const heard = $derived(items.filter((item) => library.mainClip(item)));
  const flagged = $derived(heard.filter((item) => item.flagged));
  let onlyFlagged = $state(false);
  let size = $state(4);

  let round = $state.raw<Question[]>([]);
  let at = $state(0);
  let marks = $state<Record<string, 'right' | 'wrong'>>({});
  let missed = $state.raw<string[]>([]);

  const question = $derived(round[at]);
  const target = $derived(items.find((item) => item.id === question?.target));
  const choices = $derived(question ? question.choices.map((id) => items.find((item) => item.id === id)).filter((item) => !!item) : []);
  const answered = $derived(!!question && marks[question.target] === 'right');
  const finished = $derived(round.length > 0 && at >= round.length);
  const missedItems = $derived(items.filter((item) => missed.includes(item.id)));

  function say() {
    const clip = target && library.mainClip(target);
    if (clip) void player.play(clip);
  }

  function start(ids?: string[]) {
    const pool = ids ? items.filter((item) => ids.includes(item.id)) : onlyFlagged && flagged.length ? flagged : heard;
    round = buildRound(items, new Set(pool.map((item) => item.id)), size);
    at = 0;
    marks = {};
    missed = [];
    say();
  }

  function pick(id: string) {
    if (!question || answered) return;
    const right = id === question.target;
    // Only the first try counts.
    if (!Object.keys(marks).length) {
      void attempt(() => library.answer(question.target, right));
      if (!right) missed = [...missed, question.target];
    }
    marks = { ...marks, [id]: right ? 'right' : 'wrong' };
    if (right) player.stop();
    else say();
  }

  function next() {
    at++;
    marks = {};
    if (at < round.length) say();
    else player.stop();
  }

  function end() {
    player.stop();
    round = [];
  }
</script>

<main class="wrap">
  {#if finished}
    <section class="result">
      <h2>{missed.length ? `${round.length - missed.length} of ${round.length} on the first try` : round.length === 1 ? 'Right on the first try' : `All ${round.length} on the first try`}</h2>
      {#if missedItems.length}
        <p>These need another listen.</p>
        <ul class="list">
          {#each missedItems as item (item.id)}
            {const clip = $derived(library.mainClip(item))}
            <li><span class="thumb"><Picture {item} /></span><span class="said"><b class="words">{item.expression || item.cue}</b>{#if item.expression}<span>{item.cue}</span>{/if}</span>{#if clip}<PlayButton {clip} label="" name={item.cue} />{/if}<FlagButton {item} compact /></li>
          {/each}
        </ul>
      {/if}
      <div class="row">
        {#if missed.length}<button class="btn main" onclick={() => start(missed)}><RotateCcw size={20} />Try these again</button>{/if}
        <button class={['btn', { main: !missed.length }]} onclick={() => start()}>Go again</button><button class="btn plain" onclick={end}>Done</button>
      </div>
    </section>
  {:else if question && target}
    <section class="quiz">
      <div class="progress"><span>{at + 1} of {round.length}</span><button class="btn plain" onclick={end}><X size={20} />End</button></div>
      <div class="hear">
        <button class="btn listen" onclick={say}><Volume2 size={28} />{player.current ? 'Playing' : 'Hear it again'}</button>
        <p aria-live="polite">{#if answered}<b class="words">{target.expression || target.cue}</b>{#if target.expression && target.cue}<span class="meaning">{target.cue}</span>{/if}{:else if Object.keys(marks).length}Not that one. Listen again.{:else}Tap what you hear.{/if}</p>
      </div>
      <Table items={choices} onpick={pick} {marks} describe={false} around={400} />
      <div class="after">{#if answered}<FlagButton item={target} /><button class="btn main" onclick={next}>{at + 1 < round.length ? 'Next' : 'Finish'}<ArrowRight size={20} /></button>{/if}</div>
    </section>
  {:else}
    <section class="start">
      {#if heard.length && items.length > 1}
        <div class="lead">
          <h2>Listen, then find the picture</h2>
          <p>{heard.length} {heard.length === 1 ? 'item has' : 'items have'} sound. Difficult ones come up first.</p>
          <div class="options">
            <fieldset><legend>Pictures to choose from</legend><div class="row">{#each [2, 4, 6].filter((n) => n === 2 || n <= items.length) as n (n)}<button class="btn" aria-pressed={size === n} onclick={() => (size = n)}>{n}</button>{/each}</div></fieldset>
            {#if flagged.length}<fieldset><legend>Practice</legend><div class="row"><button class="btn" aria-pressed={!onlyFlagged} onclick={() => (onlyFlagged = false)}>Everything</button><button class="btn" aria-pressed={onlyFlagged} onclick={() => (onlyFlagged = true)}><Flag size={18} />Difficult ({flagged.length})</button></div></fieldset>{/if}
          </div>
          <button class="btn main big" onclick={() => start()}>Start listening<ArrowRight size={21} /></button>
        </div>
      {:else}
        <div class="lead"><h2>Nothing to listen to yet</h2><p>Record or import a sound for at least one picture, with two or more in the lesson. Without sound, you can still use Check with your helper.</p><a class="btn main" href={lessonPath(lesson.id, 'interact')}>Go to Interact<ArrowRight size={20} /></a></div>
      {/if}
      {#if items.length}
        <ul class="list">
          {#each items as item (item.id)}
            {const clip = $derived(library.mainClip(item))}
            <li><span class="thumb"><Picture {item} /></span><span class="said"><b class="words">{item.expression || item.cue || 'Untitled'}</b><span>{item.expression ? item.cue : ''}{clip ? '' : ' No sound yet'}</span></span>{#if clip}<PlayButton {clip} label="" name={item.cue || item.expression} />{/if}<FlagButton {item} compact /></li>
          {/each}
        </ul>
        {#if lesson.sample}<p class="credit">Sample recordings are from Lingua Libre. <a href="/animals/credits.txt" target="_blank" rel="noopener">Sample credits</a></p>{/if}
      {/if}
    </section>
  {/if}
</main>

<style>
  main { flex: 1; padding-block: clamp(16px, 3vw, 36px) calc(28px + env(safe-area-inset-bottom)); }
  main :global(.btn) { color: #fff; border-color: rgb(255 255 255 / 0.55); }
  main :global(.btn.plain) { border-color: transparent; }
  main :global(.btn.main), main :global(.btn[aria-pressed='true']) { background: var(--sprout); border-color: var(--sprout); color: var(--leaf-deep); }
  @media (hover: hover) {
    main :global(.btn:hover:not(:disabled)) { background: rgb(255 255 255 / 0.12); }
    main :global(.btn.main:hover), main :global(.btn[aria-pressed='true']:hover) { background: #d0f590 !important; }
  }
  h2 { font-size: clamp(1.6rem, 1.2rem + 2vw, 2.4rem); }
  .start { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 32px clamp(28px, 6vw, 80px); }
  .lead { display: grid; gap: 16px; align-content: start; justify-items: start; }
  .lead > p { font-size: 1.125rem; max-width: 40ch; }
  .options { display: grid; gap: 18px; margin-block: 8px; }
  legend { padding: 0; margin-bottom: 8px; font-weight: 650; }
  .big { min-height: 60px; font-size: 1.15rem; padding-inline: 26px; }
  .list li { display: flex; align-items: center; gap: 12px; padding-block: 9px; border-bottom: 1px solid rgb(255 255 255 / 0.2); }
  .thumb { container-type: inline-size; flex: none; width: 58px; height: 58px; overflow: hidden; border-radius: 3px; background: var(--lilac-pale); }
  .said { flex: 1; display: grid; line-height: 1.35; }
  .said b { font-size: 1.15rem; }
  .said span { opacity: 0.85; }
  .credit { grid-column: 2; font-size: 0.9375rem; opacity: 0.9; }
  .result { display: grid; gap: 20px; max-width: 640px; margin-inline: auto; padding-top: 4vh; }
  .quiz { display: grid; gap: 18px; }
  .progress { display: flex; justify-content: space-between; align-items: center; margin-block: -8px; }
  .hear { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 12px 24px; }
  .hear p { min-width: 11em; font-size: 1.25rem; }
  .meaning { margin-left: 0.5em; opacity: 0.85; }
  main .listen { min-height: 64px; min-width: 206px; border-radius: 99px; font-size: 1.15rem; background: var(--lilac); border-color: var(--lilac); color: var(--leaf-deep); }
  main .listen:hover { background: #dccdf7 !important; }
  .after { display: flex; justify-content: center; gap: 12px; min-height: 48px; }
  .after .main { min-width: 170px; }
  @media (max-width: 760px) { .start { grid-template-columns: minmax(0, 1fr); } .credit { grid-column: 1; } .hear p { text-align: center; } }
</style>
