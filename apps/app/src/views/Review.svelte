<script lang="ts">
  import { ArrowRight, Check, Flag, Layers, RotateCcw, X } from '@lucide/svelte';
  import Dial from '../components/Dial.svelte';
  import FlagButton from '../components/FlagButton.svelte';
  import Picture from '../components/Picture.svelte';
  import Scale from '../components/Scale.svelte';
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

  const asked = $derived(target && library.mainClip(target));

  function say() {
    if (asked) void player.play(asked);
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
      <Scale total={round.length} done={round.length - missed.length} />
      {#if missedItems.length}
        <p>These need another listen.</p>
        <ul class="list">
          {#each missedItems as item (item.id)}
            {const clip = $derived(library.mainClip(item))}
            <li><span class="thumb"><Picture {item} /></span><span class="said"><b class="words">{item.expression || item.cue}</b>{#if item.expression}<span>{item.cue}</span>{/if}</span><FlagButton {item} compact />{#if clip}<Dial {clip} name={item.cue} />{/if}</li>
          {/each}
        </ul>
      {/if}
      <div class="row">
        {#if missed.length}<button class="btn main" onclick={() => start(missed)}><RotateCcw />Try these again</button>{/if}
        <button class={['btn', { main: !missed.length }]} onclick={() => start()}>{#if missed.length}<Layers />{:else}<RotateCcw />{/if}Go again</button><button class="btn" onclick={end}><Check />Done</button>
      </div>
    </section>
  {:else if question && target}
    <section class="quiz">
      <div class="progress"><span>{at + 1} of {round.length}</span><Scale total={round.length} done={at + 1} {at} /><button class="btn plain" onclick={end}><X />End</button></div>
      <div class="hear">
        <Dial clip={asked} size="large" label="Hear it again" onplay={say} />
        <p aria-live="polite">{#if answered}<b class="words">{target.expression || target.cue}</b>{#if target.expression && target.cue}<span class="meaning">{target.cue}</span>{/if}{:else if Object.keys(marks).length}<span class="ask">Not that one. Listen again.</span>{:else}<span class="ask">Tap what you hear.</span>{/if}</p>
        <div class="after">{#if answered}<button class="btn main" onclick={next}><ArrowRight />{at + 1 < round.length ? 'Next' : 'Finish'}</button><FlagButton item={target} />{/if}</div>
      </div>
      <Table items={choices} onpick={pick} {marks} describe={false} around={210} />
    </section>
  {:else}
    <section class="start">
      {#if heard.length && items.length > 1}
        <div class="lead">
          <h2>Listen, then find the picture</h2>
          <p>{heard.length} {heard.length === 1 ? 'item has' : 'items have'} sound. Difficult ones come up first.</p>
          <div class="options">
            <fieldset><legend>Pictures to choose from</legend><div class="row">{#each [2, 4, 6].filter((n) => n === 2 || n <= items.length) as n (n)}<button class="number" aria-pressed={size === n} onclick={() => (size = n)}>{n}</button>{/each}</div></fieldset>
            {#if flagged.length}<fieldset><legend>Practice</legend><div class="row"><button class="btn" aria-pressed={!onlyFlagged} onclick={() => (onlyFlagged = false)}><Layers />Everything</button><button class="btn" aria-pressed={onlyFlagged} onclick={() => (onlyFlagged = true)}><Flag />Difficult ({flagged.length})</button></div></fieldset>{/if}
          </div>
          <button class="btn main big" onclick={() => start()}><ArrowRight />Start listening</button>
        </div>
      {:else}
        <div class="lead"><h2>Nothing to listen to yet</h2><p>Record or import a sound for at least one picture, with two or more in the lesson. Without sound, you can still use Check with your helper.</p><a class="btn main" href={lessonPath(lesson.id, 'interact')}><ArrowRight />Go to Interact</a></div>
      {/if}
      {#if items.length}
        <div>
          <ul class="list">
            {#each items as item (item.id)}
              {const clip = $derived(library.mainClip(item))}
              <li><span class="thumb"><Picture {item} /></span><span class="said"><b class="words">{item.expression || item.cue || 'Untitled'}</b><span>{item.expression ? item.cue : ''}{clip ? '' : ' No sound yet'}</span></span><FlagButton {item} compact /><Dial {clip} name={item.cue || item.expression} /></li>
            {/each}
          </ul>
          {#if lesson.sample}<p class="credit">Sample recordings are from Lingua Libre. <a href="/animals/credits.txt" target="_blank" rel="noopener">Sample credits</a></p>{/if}
        </div>
      {/if}
    </section>
  {/if}
</main>

<style>
  main { flex: 1; padding-block: clamp(14px, 2.4vw, 32px) calc(28px + env(safe-area-inset-bottom)); }
  .start { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 36px clamp(28px, 7vw, 104px); }
  .lead { display: grid; gap: 14px; align-content: start; justify-items: start; }
  .lead h2 { font-size: clamp(1.9rem, 1.4rem + 1.8vw, 2.75rem); max-width: 12ch; }
  .lead > p { font-size: 1.125rem; max-width: 40ch; }
  .options { display: grid; gap: 22px; margin-block: 14px; }
  legend { padding: 0; margin-bottom: 10px; font-weight: 700; font-size: 0.9375rem; }
  .number { width: 56px; height: 56px; padding: 0; border: 0; border-radius: 50%; background: none; box-shadow: inset 0 0 0 1.5px var(--ink); font-size: 1.25rem; font-weight: 500; }
  .number[aria-pressed='true'] { background: var(--ink); color: var(--paper); }
  @media (hover: hover) { .number[aria-pressed='false']:hover { background: var(--shade); } }
  .options .row { gap: 12px; }
  .list { border-top: 1px solid var(--ink); }
  .list li { display: flex; align-items: center; gap: 12px; padding-block: 8px; border-bottom: 1px solid var(--hair); }
  .thumb { container-type: inline-size; flex: none; width: 60px; height: 60px; overflow: hidden; background: var(--shade); }
  .said { flex: 1; display: grid; line-height: 1.3; }
  .said b { font-size: 1.375rem; font-weight: 500; letter-spacing: -0.02em; line-height: 1.15; }
  .said span { color: var(--ink-soft); font-size: 0.9375rem; }
  .credit { margin-top: 14px; font-size: 0.9375rem; color: var(--ink-soft); }
  .result { display: grid; gap: 22px; max-width: 640px; padding-top: 3vh; }
  .result h2 { font-size: clamp(2.1rem, 1.5rem + 2.4vw, 3.25rem); }
  .quiz { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: 16px clamp(24px, 5vw, 72px); }
  .progress { grid-column: 1 / -1; display: flex; align-items: center; gap: 20px; margin-block: -6px 0; font-variant-numeric: tabular-nums; }
  .progress .btn { margin-left: auto; }
  .hear { display: grid; gap: 18px; align-content: start; --dial: min(100%, 100dvh - 380px); }
  .hear p { min-height: 4.6rem; padding-top: 10px; border-top: 1.5px solid var(--ink); }
  .hear b { display: block; font-size: clamp(2rem, 1.4rem + 2vw, 3rem); font-weight: 500; line-height: 1.05; letter-spacing: -0.04em; }
  .ask { font-size: 1.375rem; font-weight: 500; letter-spacing: -0.02em; }
  .meaning { color: var(--ink-soft); }
  .after { display: flex; align-items: center; gap: 28px; min-height: 60px; }
  @media (max-width: 760px) { .start { grid-template-columns: minmax(0, 1fr); } }
  /* Upright screens put the dial above the pictures. */
  @media (max-width: 760px), (max-width: 900px) and (orientation: portrait) {
    .quiz { grid-template-columns: minmax(0, 1fr); }
    .quiz :global(.table) { --around: 460px !important; }
    .hear { --dial: clamp(132px, 28vw, 230px); grid-template-columns: var(--dial) minmax(0, 1fr); gap: 0 clamp(18px, 4vw, 40px); align-items: center; }
    .hear :global(.dial) { grid-row: span 2; }
    .hear p { min-height: 62px; padding: 0; border: 0; align-self: end; }
    .hear b { font-size: clamp(1.875rem, 6vw, 3rem); }
    .after { align-self: start; gap: 20px; }
    .quiz { --pair: 1; }
  }
  @media (max-width: 480px) {
    .after { gap: 6px; }
    .after :global(.plain) { width: 48px; justify-content: center; }
    .after :global(.plain span) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  }
</style>
