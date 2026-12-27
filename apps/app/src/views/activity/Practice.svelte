<script lang="ts">
  import { RotateCw } from '@lucide/svelte';
  import { onMount, tick, untrack } from 'svelte';
  import Bookmark from '../../components/Bookmark.svelte';
  import Finish from '../../components/Finish.svelte';
  import Glyph from '../../components/Glyph.svelte';
  import Hear from '../../components/Hear.svelte';
  import Photo from '../../components/Photo.svelte';
  import Session from '../../components/Session.svelte';
  import Steps, { type Mark } from '../../components/Steps.svelte';
  import Thumb from '../../components/Thumb.svelte';
  import { away } from '../../lib/away';
  import { library } from '../../lib/library.svelte';
  import { useMedia } from '../../lib/media';
  import { explain, notice } from '../../lib/notice.svelte';
  import { player } from '../../lib/player.svelte';
  import type { Pool } from '../../lib/pool';
  import { grade, intervals, plan, retry, valid, type Grade, type Prompt } from '../../lib/practice';
  import { clock, nextUp, wait } from '../../lib/soon.svelte';

  /**
   * One word at a time: a question, a moment to remember, then the answer. Until it's asked for,
   * nothing about the answer is on the screen or read out, not even the name of a picture.
   */
  let { pool }: { pool: Pool } = $props();
  interface Card {
    prompt: Prompt;
    mark: Mark;
    /** A second go at one that was missed. There's never a third. */
    again?: boolean;
  }
  const GRADES = [
    { grade: 'again', name: 'No', meaning: 'I forgot' },
    { grade: 'hard', name: 'With effort', meaning: 'I remembered with effort' },
    { grade: 'good', name: 'Yes', meaning: 'I remembered right away' },
  ] as const;
  /** How many others come before a second go, and the fewest that make it worth having. */
  const BETWEEN = 3;
  const FEWEST = 2;
  /** The answers take the place of the button that shows them, so a second tap mustn't count as one. */
  const SETTLE = 320;

  let deck = $state.raw<Card[]>([]);
  let at = $state(0);
  let shown = $state(false);
  /** The recording has really made a sound since this card came up. */
  let heard = $state(false);
  let failed = $state(false);
  /** Asked for the answer while the recording was still loading. */
  let eager = false;
  let saving = $state(false);
  /** Whether each was remembered the first time it was asked. */
  let first = $state.raw<Record<string, boolean>>({});
  let skipped = $state.raw<string[]>([]);
  let beginning = $state(false);

  const card = $derived(deck[at]);
  const item = $derived(library.item(card?.prompt.id));
  const listening = $derived(card?.prompt.direction === 'listen');
  const clip = $derived(item && library.mainClip(item));
  const picture = $derived(item && library.pictureOf(item));
  const cue = $derived(item ? library.cueOf(item) : '');
  const pass = $derived(item && library.passOf(item));
  /** Something to read stands in for a recording that won't play. */
  const reading = $derived(!clip || (failed && !!item?.expression));
  const blocked = $derived(!!clip && player.blocked && player.current === clip.id);
  const playing = $derived(player.isOn(clip?.id));
  const played = $derived(playing && player.length ? player.time / player.length : 0);
  /** Nobody can say whether they knew something they never got to hear. */
  const answerable = $derived(listening ? reading || heard : !!item?.expression || heard);
  const stuck = $derived(listening && !answerable && (failed || blocked));
  const returns = $derived(card && item && shown ? intervals(card.prompt, clock.now) : undefined);

  const practiced = $derived(Object.keys(first).length);
  const missed = $derived(Object.keys(first).flatMap((id) => (first[id] ? [] : (library.item(id) ?? []))));
  const left = $derived(card ? undefined : plan(pool.items, clock.now));
  /** What was skipped waits until there's nothing else. */
  const rest = $derived.by(() => {
    const others = plan(pool.items.filter(({ id }) => !skipped.includes(id)), clock.now);
    return others.queue.length ? others : plan(pool.items, clock.now);
  });

  let alive = true;
  let turn = 0;
  let since = 0;
  let heading = $state<HTMLElement>();

  async function play() {
    if (!clip) return;
    const mine = ++turn;
    const whole = await player.play(clip);
    if (mine !== turn) return;
    // Some are over before anyone could see them begin.
    if (whole) return sounded();
    if (!player.error) return;
    failed = true;
    eager = false;
  }
  function sounded() {
    heard = true;
    failed = false;
    if (eager) reveal();
  }
  $effect(() => {
    if (playing && player.time > 0) untrack(sounded);
  });

  // It's said right here, next to what can be done about it. One broken file can be reported twice.
  $effect(() => {
    if (failed && player.error) player.error = '';
  });

  /** The first from here on that can still be asked. A word may have been changed or deleted since the deck was made. */
  function open(from: number) {
    turn++;
    player.stop();
    const ahead = deck.slice(from).flatMap((next): Card[] => {
      if (valid(next.prompt)) return [next];
      const now = !next.again && library.item(next.prompt.id);
      const prompt = now && plan([now]).queue[0];
      return prompt ? [{ ...next, prompt }] : [];
    });
    deck = [...deck.slice(0, from), ...ahead];
    at = from;
    shown = heard = failed = eager = false;
    if (deck[from]?.prompt.direction === 'listen') void play();
    void land();
  }
  /** Reading goes on from what has just changed. */
  async function land() {
    await tick();
    heading?.closest('main')?.scrollTo(0, 0);
    heading?.focus({ preventScroll: true });
  }

  function start() {
    beginning = !pool.items.some((other) => other.recall?.length);
    deck = rest.queue.map((prompt) => ({ prompt, mark: '' }));
    first = {};
    skipped = [];
    open(0);
  }

  function reveal() {
    if (!card || shown) return;
    if (listening && !answerable) return void (eager = !stuck);
    eager = false;
    shown = true;
    since = performance.now();
    if (!listening) void play();
    void land();
  }

  async function answer(choice: Grade) {
    if (!card || !shown || !answerable || saving || performance.now() - since < SETTLE) return;
    const { prompt, again } = card;
    saving = true;
    let kept = false;
    try {
      kept = await grade(prompt, choice);
    } catch (error) {
      if (alive) notice.show(explain(error));
      return;
    } finally {
      saving = false;
    }
    if (!alive) return;
    if (!kept) return changed();
    if (!(prompt.id in first)) first = { ...first, [prompt.id]: choice !== 'again' };
    const next = deck.with(at, { ...card, mark: choice === 'again' ? 'missed' : 'right' });
    const second = choice === 'again' && !again && next.length - at > FEWEST ? retry(prompt) : undefined;
    deck = second ? next.toSpliced(at + 1 + BETWEEN, 0, { prompt: second, mark: '', again: true }) : next;
    open(at + 1);
  }

  function skip() {
    if (!card || saving) return;
    skipped = [...skipped, card.prompt.id];
    open(at + 1);
  }

  /** Something about this word is different now, here or on another device. */
  function changed() {
    notice.show(item ? 'This card changed. This attempt didn’t count.' : 'This word was deleted.');
    open(at);
  }
  $effect(() => {
    if (card && !saving && !valid(card.prompt)) untrack(changed);
  });

  // The next sound and picture are ready before they're wanted. Nothing of them is on the page until then.
  $effect(() => {
    const files = [card, deck[at + 1]].flatMap((next) => {
      const word = library.item(next?.prompt.id);
      return word ? [library.mainClip(word)?.media, library.pictureOf(word)] : [];
    }).flatMap((media) => (media ? [useMedia(media)] : []));
    return () => files.forEach((file) => file.release());
  });

  onMount(() => {
    start();
    return () => {
      alive = false;
      turn++;
      player.stop();
    };
  });

  const keys = $derived<Record<string, () => void>>(!card ? {} : { ' ': shown ? () => void play() : reveal, Enter: reveal, r: () => void ((listening || shown) && play()), s: skip, ...Object.fromEntries(GRADES.map((entry, i) => [String(i + 1), () => void answer(entry.grade)])) });
  /** A key held down is still only one answer. */
  function held(event: KeyboardEvent) {
    if (!event.repeat || event.key === 'Tab' || event.key.startsWith('Arrow')) return;
    event.preventDefault();
    event.stopPropagation();
  }
</script>

<svelte:window onkeydowncapture={held} />

{#snippet large(text: string, said: boolean)}<span class={['large', { said }, text.length > 64 ? 'longest' : text.length > 26 ? 'long' : text.length > 12 ? 'medium' : '']} dir="auto">{text}</span>{/snippet}
{#snippet voice(corner: boolean)}
  <button class={['voice', { corner, playing }]} aria-label={blocked || !heard ? 'Tap to listen' : 'Hear it again'} onclick={() => void play()}>
    {#if played}<svg class="ring" viewBox="0 0 76 76" aria-hidden="true"><circle cx="38" cy="38" r="36.9" pathLength="1" stroke-dasharray="{Math.min(1, played)} 1" /></svg>{/if}
    <span class="play"><Glyph name="play" size={32} /></span>
  </button>
{/snippet}

<Session title={pool.name} back={pool.back} {keys}>
  {#snippet progress()}{#if card}<Steps {at} of={deck.length} marks={deck.map((other) => other.mark)} />{/if}{/snippet}
  {#snippet options()}{#if card && item}<Bookmark {item} />{/if}{/snippet}

  {#if card && item}
    <div class="stage">
      <div class="frame">
        {#key card}
          <div class="in" out:away>
            {#if picture && (shown || !listening)}<span class={['photo', { shown: listening }]}><Photo media={picture} alt={cue || 'Picture'} size="whole" /></span>
            {:else if !listening}{@render large(cue, false)}
            {:else if reading}{@render large(item.expression, true)}{/if}
            {#if clip && (listening || shown)}{@render voice(shown ? !!picture || !listening || reading : reading)}{/if}
          </div>
        {/key}
      </div>
      <div class="words">
        {#key card}
          {#if !shown}
            <h2 class="ask" bind:this={heading} tabindex="-1" data-start>{listening ? 'What does this mean?' : 'How would you say this?'}</h2>
            {#if !listening}
              {#if cue && picture}<p class="cue" dir="auto">{cue}</p>{/if}
              {#if pass}<p class="soft">{pass}</p>{/if}
            {/if}
            {#if beginning && at === 0 && !failed && !blocked}<p class="soft">Try to remember before you look. Words you miss come back sooner.</p>{/if}
          {:else}
            <div class="answer" bind:this={heading} tabindex="-1" role="group" aria-label="Answer">
              {#if item.expression && !(listening && reading && !picture)}<p class={['said word', { long: item.expression.length > 60 }]} dir="auto">{item.expression}</p>{/if}
              {#if cue && (picture || listening)}<p class={item.expression && !(listening && reading && !picture) ? 'cue' : 'meaning'} dir="auto">{cue}</p>{/if}
              {#if pass}<p class="soft">{pass}</p>{/if}
              {#if item.note}<p class="soft note" dir="auto">{item.note}</p>{/if}
              {#if item.origin?.context && item.origin.context !== item.expression}<blockquote class="said" dir="auto">{item.origin.context}</blockquote>{/if}
            </div>
          {/if}
        {/key}
        <div class="trouble" role="status">
          {#if blocked}<p class="soft">Tap to listen</p>
          {:else if failed}
            <p>{listening && !shown && item.expression ? 'This recording won’t play, so read it instead.' : 'This recording won’t play.'}</p>
            {#if !answerable}<button class="btn small" onclick={() => void play()}><RotateCw />Try again</button>{/if}
          {/if}
        </div>
      </div>
    </div>
  {:else if practiced}
    <Finish title="{practiced} practiced">
      {@render status()}
      {#if missed.length}
        <h3 id="missed">Missed on the first try</h3>
        <ul aria-labelledby="missed">
          {#each missed as word (word.id)}
            {const name = $derived(library.cueOf(word))}
            <li><Thumb item={word} size={60} /><span class="what">{#if word.expression}<span class="said" dir="auto">{word.expression}</span>{/if}<span class={{ soft: word.expression }} dir="auto">{name}</span></span><Bookmark item={word} />{#if library.mainClip(word)}<Hear clip={library.mainClip(word)} name={name || word.expression} />{/if}</li>
          {/each}
        </ul>
      {/if}
      {#snippet actions()}{@render onward()}{/snippet}
    </Finish>
  {:else if skipped.length}
    <Finish title="No answers saved">Skipped words are still here.{#snippet actions()}{@render onward()}{/snippet}</Finish>
  {:else}
    <Finish title={left?.due ? `${left.due} due` : 'Nothing due right now'}>{@render status()}{#snippet actions()}{@render onward()}{/snippet}</Finish>
  {/if}

  {#snippet above()}
    {#if card}
      <div class="over">
        <p id="remembered">{shown ? 'Did you remember?' : ''}</p>
        <button class="btn small quiet" onclick={skip}>Skip</button>
      </div>
    {/if}
  {/snippet}

  {#snippet dock()}
    {#if card && item}
      <div class="across">
        {#if shown}
          <div class="grades" role="group" aria-labelledby="remembered">
            {#each GRADES as entry, i (entry.grade)}
              <button class={entry.grade} style:--n={i} aria-disabled={!answerable} aria-label="{entry.name}. {entry.meaning}. {returns ? `This question again in ${wait(returns[entry.grade], true)}` : ''}" onclick={() => void answer(entry.grade)}>
                <b>{entry.name}</b><small class="nums">{returns ? wait(returns[entry.grade]) : ''}</small>
              </button>
            {/each}
          </div>
        {:else}<button class="show" aria-disabled={stuck} onclick={reveal}>{!listening && !item.expression ? 'Hear the speaker' : 'Show answer'}</button>{/if}
      </div>
    {/if}
  {/snippet}
</Session>

{#snippet status()}
  {#if left}
    <p class="status">{#if practiced}{left.due ? `${left.due.toLocaleString()} still due` : 'Nothing due right now'}{/if}{#if !left.due && left.next !== null}<span>{nextUp(left.next, clock.now)}</span>{/if}</p>
  {/if}
{/snippet}
{#snippet onward()}
  {#if rest.queue.length}<button class="btn primary" onclick={start}>Keep going</button>{/if}
  <a class={['btn', { primary: !rest.queue.length }]} href={pool.back}>Done</a>
{/snippet}

<style>
  /* The same room as the other activities: one thing to look at, and its words beside it or below. */
  .stage { flex: 1; min-height: 0; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr) minmax(0, 1fr); align-items: center; gap: clamp(28px, 5vw, 72px); width: min(100%, 1120px); margin-inline: auto; }
  .frame { display: grid; justify-self: end; width: min(100%, var(--short), 540px); max-height: 100%; aspect-ratio: 1; }
  .in { position: relative; grid-area: 1 / 1; min-height: 0; border-radius: 24px; overflow: hidden; container-type: size; background: var(--sunken); animation: in 0.42s var(--settle) backwards; }
  @keyframes in { from { opacity: 0; transform: translateX(28px); } }
  .photo { display: block; width: 100%; height: 100%; }
  .photo.shown { animation: uncover 0.42s var(--settle); }
  @keyframes uncover { from { opacity: 0; transform: scale(1.04); } }
  .large { display: grid; place-content: center; width: 100%; height: 100%; padding: 8cqmin; font-size: clamp(1.25rem, 13.5cqi, 3.75rem); font-weight: 600; line-height: 1.1; letter-spacing: -0.025em; text-align: center; text-wrap: balance; overflow-wrap: anywhere; hyphens: auto; animation: appear 0.32s ease-out; }
  .large.said { font-weight: 500; letter-spacing: 0; }
  .medium { font-size: clamp(1.125rem, 11.4cqi, 3.25rem); }
  .long { font-size: clamp(1.0625rem, 9cqi, 2.25rem); line-height: 1.2; }
  .longest { font-size: clamp(1rem, 6.4cqi, 1.5rem); line-height: 1.3; }

  /* The voice is the question, so it fills the frame. With the answer it makes room and stays within reach. */
  .voice { --size: clamp(116px, 40cqmin, 196px); position: absolute; right: calc(50% - var(--size) / 2); bottom: calc(50% - var(--size) / 2); display: grid; place-items: center; width: var(--size); height: var(--size); border-radius: 50%; background: var(--gold); color: var(--ink); box-shadow: 0 0 0 0 var(--paper); user-select: none; transition: right 0.42s var(--settle), bottom 0.42s var(--settle), width 0.42s var(--settle), height 0.42s var(--settle), box-shadow 0.42s var(--settle), background-color 0.2s ease-out, scale 0.14s ease-out; }
  .voice.corner { --size: 68px; right: 16px; bottom: 16px; box-shadow: 0 0 0 6px var(--paper); }
  .voice:active { scale: 0.96; }
  .voice:focus-visible { outline-offset: 8px; }
  .play { width: 42%; height: 42%; }
  .play :global(svg) { width: 100%; height: 100%; }
  .ring { position: absolute; inset: 0; rotate: -90deg; }
  .ring circle { fill: none; stroke: currentColor; stroke-width: 2.4; }
  .corner .ring circle { r: 36.3px; stroke-width: 3.6; }

  .words { display: flex; flex-direction: column; justify-content: safe center; gap: 14px; max-height: 100%; padding: 6px 6px 6px 0; overflow-y: auto; }
  .ask { font-size: clamp(1.625rem, 1.2rem + 1.8vw, 2.625rem); line-height: 1.08; letter-spacing: -0.034em; animation: appear 0.32s ease-out; }
  .answer { display: grid; gap: 10px; animation: rise 0.42s var(--settle); }
  .word { font-size: clamp(2.125rem, 1.4rem + 3vw, 4rem); font-weight: 400; line-height: 1.08; letter-spacing: -0.01em; white-space: pre-line; }
  .word.long { font-size: clamp(1.375rem, 1.24rem + 0.6vw, 1.75rem); line-height: 1.4; letter-spacing: 0; }
  .meaning { font-size: clamp(1.75rem, 1.3rem + 1.8vw, 2.75rem); font-weight: 600; line-height: 1.1; letter-spacing: -0.03em; overflow-wrap: anywhere; }
  .cue { font-size: 1.25rem; line-height: 1.35; color: var(--ink-2); overflow-wrap: anywhere; }
  .note { white-space: pre-line; overflow-wrap: anywhere; }
  blockquote { margin: 4px 0 0; padding: 12px 18px 14px; border-radius: 16px; background: var(--raised); font-size: 1.1875rem; font-weight: 400; line-height: 1.45; }
  .trouble { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; }
  .trouble:empty { display: none; }

  .over { display: flex; align-items: center; justify-content: space-between; width: min(100%, 620px); min-height: 40px; padding-inline: 18px 4px; }
  .over p { font-weight: 550; }
  .over .btn { color: var(--ink-2); }
  .show, .grades { flex: 1; height: 62px; }
  .show, .grades button { border-radius: 31px; text-align: center; user-select: none; transition: background-color 0.14s ease-out, opacity 0.14s ease-out, scale 0.14s ease-out; }
  .show { background: var(--ink); color: var(--paper); font-size: 1.0625rem; font-weight: 550; }
  .grades { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
  .grades button { display: grid; align-content: center; padding: 4px 2px; background: var(--sunken); line-height: 1.2; animation: appear 0.24s ease-out; }
  .grades b { font-size: min(1rem, 4.6vw); font-weight: 550; letter-spacing: -0.01em; white-space: nowrap; }
  .grades small { font-size: min(0.8125rem, 3.8vw); color: var(--ink-2); white-space: nowrap; }
  .grades .good { background: var(--teal); color: #fff; }
  .grades .good small { color: #dcebe8; }
  :is(.show, .grades button):active:not([aria-disabled='true']) { scale: 0.97; }
  :is(.show, .grades button)[aria-disabled='true'] { opacity: 0.34; cursor: default; }
  @media (hover: hover) {
    .voice:hover { background: #f4bf45; }
    .show:hover:not([aria-disabled='true']) { background: var(--ink-hover); }
    .grades button:hover:not([aria-disabled='true']) { background: #e1dbcd; }
    .grades .good:hover:not([aria-disabled='true']) { background: #1a6a61; }
  }

  .status span { display: block; }
  h3 { margin-top: 22px; color: var(--ink); }
  ul { display: grid; gap: 4px; margin-top: 10px; color: var(--ink); text-align: left; }
  li { display: flex; align-items: center; gap: 4px; padding: 6px 12px 6px 6px; border-radius: 20px; background: var(--raised); }
  .what { flex: 1; display: grid; padding-left: 10px; line-height: 1.25; overflow-wrap: anywhere; }
  .what .said { font-size: 1.25rem; }

  @media (max-width: 599px) and (max-aspect-ratio: 3/2), (max-width: 760px) and (max-aspect-ratio: 4/5) {
    .stage { display: flex; flex-direction: column; align-items: stretch; gap: 18px; overflow-y: auto; margin-inline: -6px; padding-inline: 6px; width: auto; }
    .frame { flex: 0 1 min(var(--short) * 0.5, 100vw); min-height: calc(var(--short) * 0.3); width: 100%; max-width: none; justify-self: stretch; aspect-ratio: auto; max-height: none; }
    .in { border-radius: 20px; }
    .words { flex: 1 0 auto; justify-content: flex-start; max-height: none; padding: 0 0 8px; overflow: visible; }
    @media (hover: none) { .stage { overflow: visible; } }
  }
</style>
