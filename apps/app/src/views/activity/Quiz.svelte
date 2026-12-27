<script lang="ts">
  import { ArrowRight, Check, Eye, SlidersHorizontal } from '@lucide/svelte';
  import { onMount, untrack } from 'svelte';
  import Blank from '../../components/Blank.svelte';
  import Bookmark from '../../components/Bookmark.svelte';
  import Choose from '../../components/Choose.svelte';
  import Disc from '../../components/Disc.svelte';
  import Face from '../../components/Face.svelte';
  import Finish from '../../components/Finish.svelte';
  import Glyph from '../../components/Glyph.svelte';
  import Hear from '../../components/Hear.svelte';
  import Session from '../../components/Session.svelte';
  import Sheet from '../../components/Sheet.svelte';
  import Steps from '../../components/Steps.svelte';
  import Stepper from '../../components/Stepper.svelte';
  import Thumb from '../../components/Thumb.svelte';
  import { away } from '../../lib/away';
  import { library } from '../../lib/library.svelte';
  import { attempt } from '../../lib/notice.svelte';
  import { pack } from '../../lib/pack';
  import { player } from '../../lib/player.svelte';
  import type { Pool } from '../../lib/pool';
  import { prefs } from '../../lib/prefs.svelte';
  import { buildRound, type Question } from '../../lib/quiz';
  import type { Item } from '../../lib/types';

  /** A real voice, and a handful of pictures it could be. Only the first try counts. */
  let { pool }: { pool: Pool } = $props();
  const MOST = 20;
  const heard = untrack(() => pool.heard.map((item) => item.id));
  // A small set borrows from the rest of the language, so there's always something to choose between.
  const offer = untrack(() => {
    const enough = pool.lesson ? 2 : prefs.current.choices;
    if (pool.items.length >= enough || !pool.language) return pool.items;
    const rest = library.lessonsOf(pool.language.id).flatMap((lesson) => library.cardsOf(lesson.id)).filter((item) => !pool.items.includes(item));
    return [...pool.items, ...rest];
  }).map((item) => item.id);

  const items = (ids: readonly string[]) => ids.flatMap((id) => library.item(id) ?? []);
  function look(item: Item) {
    const picture = library.pictureOf(item);
    if (picture && prefs.current.answers === 'pictures') return picture.kind === 'blob' ? picture.id : picture.path;
    return library.cueOf(item) || item.expression;
  }
  const make = (ids: readonly string[]) => buildRound({ ask: items(ids), offer: items(offer), look, size: prefs.current.choices, most: MOST });

  let round = $state.raw<Question[]>([]);
  let at = $state(0);
  let wrong = $state.raw<string[]>([]);
  let found = $state(false);
  /** Whether each was found on the first try. */
  let first = $state.raw<Record<string, boolean>>({});
  let choosing = $state(false);
  let asked = new Set<string>();

  const question = $derived(round[at]);
  const target = $derived(library.item(question?.target));
  const clip = $derived(target && library.mainClip(target));
  const choices = $derived(question ? items(question.choices) : []);
  const over = $derived(round.length > 0 && at >= round.length);
  const missed = $derived(items(round.map((entry) => entry.target).filter((id) => first[id] === false)));

  let timer: ReturnType<typeof setTimeout> | undefined;
  const say = () => void (clip && player.play(clip));

  function start(ids?: readonly string[]) {
    // Each round brings up ones that haven't been asked yet, until all have.
    const fresh = heard.filter((id) => !asked.has(id));
    if (!fresh.length) asked = new Set();
    round = make(ids ?? (fresh.length ? fresh : heard));
    round.forEach((entry) => asked.add(entry.target));
    at = 0;
    first = {};
    ask();
  }
  function ask() {
    clearTimeout(timer);
    wrong = [];
    found = false;
    if (at < round.length) say();
    else player.stop();
  }
  function next() {
    at++;
    ask();
  }

  function score(right: boolean) {
    if (!question || question.target in first) return;
    first = { ...first, [question.target]: right };
    void attempt(() => library.answer(question.target, right));
  }
  function pick(id: string) {
    if (!question || found || wrong.includes(id)) return;
    const right = id === question.target;
    const once = !wrong.length;
    score(right);
    if (!right) {
      wrong = [...wrong, id];
      say();
      return;
    }
    found = true;
    if (once) timer = setTimeout(next, 1250);
  }
  function reveal() {
    score(false);
    found = true;
    say();
  }

  /** The way answers look has changed, so what's left is asked again in the new way. */
  function remake(change: Partial<{ answers: 'pictures' | 'words'; choices: number }>) {
    prefs.set(change);
    round = [...round.slice(0, at), ...make(round.slice(at).map((entry) => entry.target))];
    wrong = [];
    found = false;
  }

  onMount(() => {
    start();
    return () => clearTimeout(timer);
  });

  let width = $state(0);
  let height = $state(0);
  const gap = $derived(width < 600 ? 10 : 16);
  const box = $derived(pack(choices.length, width, height, gap));
  const played = $derived(player.isOn(clip?.id) && player.length ? player.time / player.length : 0);
  const keys = $derived<Record<string, () => void>>(over ? {} : { ' ': say, r: say, ...(found ? { Enter: next, ArrowRight: next } : {}), ...Object.fromEntries(choices.map((choice, i) => [String(i + 1), () => pick(choice.id)])) });
</script>

<Session title={pool.name} back={pool.back} {keys}>
  {#snippet progress()}{#if question}<Steps {at} of={round.length} marks={round.map(({ target: id }) => (first[id] === undefined ? '' : first[id] ? 'right' : 'missed'))} />{/if}{/snippet}
  {#snippet options()}
    {#if question && target}<span class={['later', { waiting: !found }]}><Bookmark item={target} /></span>{/if}
    <button class="round" aria-label="Quiz options" onclick={() => (choosing = true)}><SlidersHorizontal /></button>
  {/snippet}

  {#if over}
    <Finish title={missed.length ? `${round.length - missed.length} of ${round.length} the first time` : round.length === 1 ? 'Right the first time' : `All ${round.length}, first time`}>
      {#if missed.length}
        <p>{missed.length === 1 ? 'This one needs' : 'These need'} another listen.</p>
        <ul class="missed">
          {#each missed as item (item.id)}
            {const name = $derived(library.cueOf(item))}
            <li><Thumb {item} size={60} /><span class="what">{#if item.expression}<span class="said" dir="auto">{item.expression}</span>{/if}<span class={{ soft: item.expression }} dir="auto">{name}</span></span><Bookmark {item} /><Hear clip={library.mainClip(item)} name={name || item.expression} /></li>
          {/each}
        </ul>
      {/if}
      {#snippet actions()}
        {#if missed.length}<button class="btn primary" onclick={() => start(missed.map((item) => item.id))}>Try {missed.length === 1 ? 'it' : 'these'} again</button>{/if}
        <button class="btn" onclick={() => start()}>Another round</button>
        <a class={['btn', { primary: !missed.length }]} href={pool.back}>Done</a>
      {/snippet}
    </Finish>
  {:else if question}
    <div class="stage" bind:clientWidth={width} bind:clientHeight={height}>
      {#key at}
        <ul out:away style:grid-template-columns="repeat({box.columns}, {box.width}px)" style:gap="{gap}px">
          {#each choices as item, i (item.id)}
            {const right = $derived(found && item.id === question.target)}
            {const not = $derived(wrong.includes(item.id))}
            <li class="rise" style:--n={i * 0.4} style:height="{box.height}px">
              <button class={{ hit: right, not, rest: found && !right }} disabled={not || found} onclick={() => pick(item.id)}>
                <Face {item} size="whole" quiet as={prefs.current.answers} />
                {#if library.pictureOf(item) && prefs.current.answers === 'pictures'}<span class="hidden">Picture {i + 1}</span>{/if}
                {#if right}<span class="badge"><Check strokeWidth={3} /><span class="hidden">Right</span></span>{:else if not}<span class="hidden">Not this one</span>{/if}
              </button>
            </li>
          {/each}
        </ul>
      {/key}
    </div>
  {:else}
    <Blank title="A quiz needs two that look different">Add another picture, or give this one a reminder, and there will be something to choose between.{#snippet actions()}<a class="btn primary" href={pool.back}>Go back</a>{/snippet}</Blank>
  {/if}

  {#snippet above()}
    {#if question}
      <div class="line" aria-live="polite">
        {#if found && target}<p class="answer rise">{#if target.expression}<span class="said" dir="auto">{target.expression}</span>{/if}<span class={{ soft: target.expression }} dir="auto">{library.cueOf(target)}</span></p>
        {:else if player.blocked}<p>Tap the disc to hear it.</p>
        {:else if wrong.length}<p>Not that one. Listen again.</p>
        {:else}<p class="soft">Which one do you hear?</p>{/if}
      </div>
    {/if}
  {/snippet}

  {#snippet dock()}
    {#if question}
      <div class="left"><button class="tool" disabled={found} onclick={reveal}><Eye />Show me</button></div>
      <Disc label="Hear it again" progress={played} onclick={say}><Glyph name="play" size={34} /></Disc>
      <div class="right"><button class={['tool', { ready: found }]} disabled={!found} onclick={next}><ArrowRight />{at + 1 < round.length ? 'Next' : 'Finish'}</button></div>
    {/if}
  {/snippet}
</Session>

{#if choosing}
  <Sheet title="Quiz" onclose={() => (choosing = false)}>
    <div class="settings">
      <div class="set"><span>Choose from</span><Choose label="Choose from" value={prefs.current.answers} options={[{ value: 'pictures', label: 'Pictures' }, { value: 'words', label: 'Reminders' }]} onchange={(answers) => remake({ answers })} /></div>
      <Stepper label="How many" value={prefs.current.choices} min={2} max={6} onchange={(amount) => remake({ choices: amount })} />
    </div>
  </Sheet>
{/if}

<style>
  .stage { flex: 1; display: grid; min-height: 0; margin-top: 6px; }
  .stage > ul { grid-area: 1 / 1; display: grid; place-content: center; }
  li button { position: relative; display: block; width: 100%; height: 100%; border-radius: clamp(14px, 2vw, 22px); transition: opacity 0.24s ease-out, scale 0.32s var(--settle); }
  li button:active:not(:disabled) { scale: 0.975; }
  .not { opacity: 0.2; scale: 0.94; }
  .rest { opacity: 0.3; }
  .hit::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 7px var(--teal), inset 0 0 0 10px var(--paper); animation: appear 0.14s ease-out; }
  /* In the corner, so the picture and the word can be taken in together. */
  .badge { position: absolute; right: clamp(9px, 1.4vw, 18px); top: clamp(9px, 1.4vw, 18px); display: grid; place-items: center; width: clamp(40px, 5vw, 60px); height: clamp(40px, 5vw, 60px); border-radius: 50%; background: var(--teal); color: #fff; box-shadow: 0 0 0 3px var(--paper); animation: land 0.42s var(--land); }
  .badge :global(svg) { width: 54%; height: 54%; }
  .line { display: grid; place-items: center; min-height: 48px; text-align: center; }
  /* Two lines are no taller than the question was, so the pictures stay where they are. */
  .answer { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; gap: 2px 12px; margin-block: -6px; line-height: 1.2; }
  .answer .said { font-size: clamp(1.75rem, 1.4rem + 1.4vw, 2.375rem); line-height: 1.15; }
  .ready { background: var(--ink); color: var(--paper); }
  .missed { display: grid; gap: 4px; margin-top: 14px; color: var(--ink); text-align: left; }
  .missed li { display: flex; align-items: center; gap: 4px; padding: 6px 12px 6px 6px; border-radius: 20px; background: var(--raised); }
  .what { flex: 1; display: grid; padding-left: 10px; line-height: 1.25; }
  .what .said { font-size: 1.25rem; }
  /* Its place is kept, so nothing beside it moves when it comes. */
  .later { transition: opacity 0.2s ease-out, visibility 0.2s; }
  .waiting { opacity: 0; visibility: hidden; }
  .settings { display: grid; gap: 8px; }
  .set { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; min-height: 52px; font-weight: 500; }
  @media (hover: hover) { .ready:hover:not(:disabled, [aria-pressed='true']) { background: var(--ink-hover); } }
</style>
