<script lang="ts">
  import { Eye, EyeOff, Repeat, Shuffle } from '@lucide/svelte';
  import { onMount, untrack } from 'svelte';
  import Bookmark from '../../components/Bookmark.svelte';
  import Disc from '../../components/Disc.svelte';
  import Finish from '../../components/Finish.svelte';
  import Glyph from '../../components/Glyph.svelte';
  import Pick from '../../components/Pick.svelte';
  import Session from '../../components/Session.svelte';
  import Speed from '../../components/Speed.svelte';
  import Spread from '../../components/Spread.svelte';
  import Steps from '../../components/Steps.svelte';
  import { library } from '../../lib/library.svelte';
  import { player } from '../../lib/player.svelte';
  import type { Pool } from '../../lib/pool';
  import { prefs } from '../../lib/prefs.svelte';
  import { shuffle } from '../../lib/quiz';
  import { stayAwake } from '../../lib/wake';

  /** Hands free: a voice, a space to say it back, then the next one. */
  let { pool }: { pool: Pool } = $props();
  const ids = untrack(() => pool.heard.map((item) => item.id));
  let order = $state.raw(untrack(() => (prefs.current.shuffle ? shuffle(ids) : ids)));
  let at = $state(0);
  let from = $state(1);
  let over = $state(false);
  const item = $derived(library.item(order[at]));
  const clip = $derived(item && library.mainClip(item));
  /** Going, whether that's a voice or the space after it. */
  const on = $derived(player.playing);
  const played = $derived(player.length && player.current ? player.time / player.length : 0);

  let turn = 0;
  async function run() {
    const mine = ++turn;
    let failed = 0;
    over = false;
    while (mine === turn) {
      const sound = clip;
      if (sound) {
        for (let time = 0; time < prefs.current.repeats; time++) {
          const whole = await player.play(sound);
          if (mine !== turn) return;
          if (!whole) {
            if (player.blocked) return; // waits for a tap
            failed++;
            break;
          }
          failed = 0;
          await player.rest(prefs.current.gap || 0.7);
          if (mine !== turn) return;
        }
      } else failed++;
      // One missing file shouldn't end it. All of them should.
      if (failed >= order.length) return player.stop();
      from = 1;
      if (at + 1 < order.length) at++;
      else if (prefs.current.around) {
        if (prefs.current.shuffle) order = shuffle(ids);
        at = 0;
      } else return end();
    }
  }
  function end() {
    turn++;
    player.stop();
    over = true;
  }
  function go(by: number) {
    from = by;
    if (at + by >= order.length && !prefs.current.around) return end();
    at = (at + by + order.length) % order.length;
    void run();
  }
  const back = () => (!player.resting && player.time > 1.5 ? void run() : go(at ? -1 : 0));
  function toggle() {
    if (player.playing) player.pause();
    else if (player.current && !player.blocked) void player.resume();
    else void run();
  }
  function mix() {
    prefs.set({ shuffle: !prefs.current.shuffle });
    // What's playing keeps playing. Only what follows changes.
    const now = order[at]!;
    order = prefs.current.shuffle ? [now, ...shuffle(ids.filter((id) => id !== now))] : ids;
    at = order.indexOf(now);
  }

  onMount(() => {
    void run();
    return () => turn++;
  });
  $effect(() => stayAwake());
  $effect(() => {
    if (!item || over) return;
    const art = library.pictureOf(item);
    return player.show({ title: item.expression || library.cueOf(item) || pool.name, by: pool.language?.name ?? pool.name, art, previous: () => back(), next: () => go(1) });
  });
</script>

<Session title={pool.name} back={pool.back} keys={over ? {} : { ' ': toggle, ArrowRight: () => go(1), ArrowLeft: back, s: mix, h: () => prefs.set({ words: !prefs.current.words }) }}>
  {#snippet progress()}{#if !over}<Steps {at} of={order.length} />{/if}{/snippet}
  {#snippet options()}{#if !over && item}<Bookmark {item} />{/if}{/snippet}

  {#if over || !item}
    <Finish title={order.length === 1 ? 'That’s the one' : `That’s all ${order.length}`}>
      {#snippet actions()}<button class="btn" onclick={() => { at = 0; void run(); }}>Go again</button><a class="btn primary" href={pool.back}>Done</a>{/snippet}
    </Finish>
  {:else}
    <Spread {item} {from}>
      {#key item.id}
        <p class={['turn', { yours: player.resting && prefs.current.gap }]} aria-hidden="true">{player.blocked ? 'Tap the disc to begin' : player.resting && prefs.current.gap ? 'Say it back' : on ? 'Listen' : 'Paused'}</p>
        {#if prefs.current.words}
          {#if item.expression}<p class={['said word', { long: item.expression.length > 110 }]} dir="auto">{item.expression}</p>{/if}
          {#if library.pictureOf(item) && library.cueOf(item)}<p class="cue" dir="auto">{library.cueOf(item)}</p>{/if}
        {/if}
      {/key}
    </Spread>
  {/if}

  {#snippet above()}
    {#if !over}
      <Pick label="Pause to say it back" value={prefs.current.gap} options={[0, 1, 2, 3, 4, 5, 8, 12].map((gap) => ({ value: gap, label: gap ? `${gap} s pause` : 'No pause' }))} onchange={(gap) => prefs.set({ gap })} />
      <Pick label="Times to play each one" value={prefs.current.repeats} options={[1, 2, 3, 4, 5].map((times) => ({ value: times, label: times === 1 ? 'Once each' : times === 2 ? 'Twice each' : `${times} times each` }))} onchange={(repeats) => prefs.set({ repeats })} />
      <button class={['btn small', { picked: prefs.current.shuffle }]} aria-pressed={prefs.current.shuffle} onclick={mix}><Shuffle /><span class="wide">Shuffle</span></button>
      <button class={['round small filled', { picked: prefs.current.around }]} aria-pressed={prefs.current.around} aria-label="Go round again at the end" title="Go round again at the end" onclick={() => prefs.set({ around: !prefs.current.around })}><Repeat /></button>
    {/if}
  {/snippet}

  {#snippet dock()}
    {#if !over}
      <div class="left"><Speed /><button class="tool" onclick={back}><Glyph name="previous" size={22} />Previous</button></div>
      <Disc tone={player.resting && prefs.current.gap ? 'ink' : 'gold'} label={on ? 'Pause' : 'Play'} progress={played} onclick={toggle}><Glyph name={on ? 'pause' : 'play'} size={32} /></Disc>
      <div class="right">
        <button class="tool" onclick={() => go(1)}><Glyph name="next" size={22} />Next</button>
        <button class="tool" aria-pressed={!prefs.current.words} onclick={() => prefs.set({ words: !prefs.current.words })}>{#if prefs.current.words}<Eye />{:else}<EyeOff />{/if}Words</button>
      </div>
    {/if}
  {/snippet}
</Session>

<style>
  .turn { color: var(--ink-2); font-weight: 550; }
  .yours { color: var(--ink); }
  .word { font-size: clamp(2.25rem, 1.4rem + 3.6vw, 4.5rem); font-weight: 400; line-height: 1.08; letter-spacing: -0.01em; white-space: pre-line; }
  .long { font-size: clamp(1.375rem, 1.24rem + 0.6vw, 1.625rem); line-height: 1.45; letter-spacing: 0; }
  .cue { font-size: 1.25rem; line-height: 1.35; color: var(--ink-2); }
  @media (max-width: 480px) { .wide { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); } .btn:has(.wide) { width: 40px; padding: 0 !important; } }
  .picked, .picked.filled { background: var(--ink); color: var(--paper); }
  @media (hover: hover) { .picked:hover:not(:disabled), .picked.filled:hover:not(:disabled) { background: var(--ink-hover); } }
</style>
