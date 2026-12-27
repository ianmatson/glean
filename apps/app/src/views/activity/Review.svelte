<script lang="ts">
  import { ArrowRight, Ellipsis, Eye, EyeOff, Pencil, Repeat } from '@lucide/svelte';
  import { onMount, untrack } from 'svelte';
  import Bookmark from '../../components/Bookmark.svelte';
  import Disc from '../../components/Disc.svelte';
  import Finish from '../../components/Finish.svelte';
  import Glyph from '../../components/Glyph.svelte';
  import ItemSheet from '../../components/ItemSheet.svelte';
  import Menu from '../../components/Menu.svelte';
  import Scrubber from '../../components/Scrubber.svelte';
  import Session from '../../components/Session.svelte';
  import Speed from '../../components/Speed.svelte';
  import Spread from '../../components/Spread.svelte';
  import Steps from '../../components/Steps.svelte';
  import Write from '../../components/Write.svelte';
  import { library } from '../../lib/library.svelte';
  import { writes } from '../../lib/notice.svelte';
  import { player } from '../../lib/player.svelte';
  import type { Pool } from '../../lib/pool';
  import { prefs } from '../../lib/prefs.svelte';
  import { libraryPath } from '../../lib/route.svelte';

  /** Everything recorded, in order, at whatever pace suits. */
  let { pool }: { pool: Pool } = $props();
  const ids = untrack(() => pool.heard.map((item) => item.id));
  const list = $derived(ids.flatMap((id) => library.item(id) ?? []));
  let at = $state(0);
  let from = $state(1);
  let over = $state(false);
  let editing = $state<string | null>(null);
  const item = $derived(list[Math.min(at, list.length - 1)]);
  const clip = $derived(item && library.mainClip(item));
  const playing = $derived(player.isOn(clip?.id));
  /** Shown just this once, with the words turned off. */
  let peeked = $state<string | null>(null);
  const words = $derived(prefs.current.words || peeked === item?.id);
  const pass = $derived(item && library.passOf(item));

  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function play() {
    clearTimeout(timer);
    const mine = ++turn;
    if (!clip || !(await player.play(clip)) || mine !== turn || !prefs.current.onward || editing) return;
    // A breath between one and the next, unless someone has started writing.
    timer = setTimeout(() => {
      if (mine === turn && !document.activeElement?.closest('textarea')) go(at + 1);
    }, 900);
  }
  onMount(() => {
    void play();
    return () => clearTimeout(timer);
  });

  function go(to: number, start = true) {
    clearTimeout(timer);
    turn++;
    player.stop();
    from = Math.sign(to - at) || 1;
    if (to >= list.length) return void (over = true);
    at = Math.max(0, to);
    over = false;
    if (start) void play();
  }
  function toggle() {
    clearTimeout(timer);
    // Pausing leaves the same turn running, so it still goes on by itself at the end.
    if (clip && player.current === clip.id && player.time < player.length - 0.05 && player.time > 0) player.toggle(clip);
    else void play();
  }
  /** Back to the start of this one first, then to the one before. */
  const back = () => (player.time > 1.2 || !at ? void play() : go(at - 1));
  const flagged = $derived(list.filter((other) => other.flagged).length);
</script>

<Session
  title={pool.name} back={pool.back}
  keys={over || editing ? {} : { ' ': toggle, ArrowRight: () => go(at + 1), ArrowLeft: back, r: () => void play(), h: () => prefs.set({ words: !prefs.current.words }), ',': () => player.skip(-3), '.': () => player.skip(3) }}
>
  {#snippet progress()}{#if !over}<Steps {at} of={list.length} marks={list.map((_, index) => (index < at ? 'done' : ''))} />{/if}{/snippet}
  {#snippet options()}
    {#if !over && item}
      <Bookmark {item} />
      <Menu aria-label="More">
        {#snippet trigger()}<Ellipsis />{/snippet}
        {#snippet children(close)}
          <button role="menuitem" onclick={() => { close(); player.stop(); editing = item.id; }}><Pencil />Open the details</button>
          <button role="menuitem" onclick={() => { close(); go(0); }}><Repeat />Start again from the first</button>
          <hr />
          <button role="menuitemcheckbox" aria-checked={prefs.current.onward} onclick={() => { prefs.set({ onward: !prefs.current.onward }); close(); }}><span>Go on by itself<small>Plays the next one when this ends</small></span></button>
        {/snippet}
      </Menu>
    {/if}
  {/snippet}

  {#if over || !item}
    <Finish title={list.length === 1 ? 'That’s the one' : `That’s all ${list.length}`}>
      {flagged ? `${flagged} ${flagged === 1 ? 'is' : 'are'} bookmarked to come back to.` : 'Bookmark the ones you’re unsure of, and they’ll gather in one place.'}
      {#snippet actions()}
        <button class="btn" onclick={() => go(0)}>Go again</button>
        {#if flagged && pool.language}<a class="btn" href={libraryPath({ show: 'bookmarked' }, 'review')}>Review bookmarks</a>{/if}
        <a class="btn primary" href={pool.back}>Done</a>
      {/snippet}
    </Finish>
  {:else}
    <Spread {item} {from}>
      {#key item.id}
        {#if pass}<p class="soft">{pass}</p>{/if}
        {#if words}
          <Write said bare hideLabel value={item.expression} label="What they say" placeholder="Write what you hear" onsave={writes(item.id, 'expression')} />
          {#if library.pictureOf(item) && library.cueOf(item)}<p class="cue" dir="auto">{library.cueOf(item)}</p>{/if}
          {#if item.note}<p class="soft" dir="auto">{item.note}</p>{/if}
        {:else}<button class="btn" onclick={() => (peeked = item.id)}><Eye />Show what’s written</button>{/if}
      {/key}
    </Spread>
  {/if}

  {#snippet dock()}
    {#if !over && item}
      <div class="across">
        <button class="round small" aria-label="Back 3 seconds" onclick={() => player.skip(-3)}><Glyph name="back" size={25} /></button>
        <Scrubber {clip} />
        <button class="round small" aria-label="Forward 3 seconds" onclick={() => player.skip(3)}><Glyph name="forward" size={25} /></button>
      </div>
      <div class="left"><Speed /><button class="tool" onclick={back}><Glyph name="previous" size={22} />Previous</button></div>
      <Disc label={playing ? 'Pause' : 'Play'} onclick={toggle}><Glyph name={playing ? 'pause' : 'play'} size={32} /></Disc>
      <div class="right">
        <button class="tool" onclick={() => go(at + 1)}>{#if at + 1 < list.length}<Glyph name="next" size={22} />Next{:else}<ArrowRight />Finish{/if}</button>
        <button class="tool" aria-pressed={!prefs.current.words} onclick={() => { peeked = null; prefs.set({ words: !prefs.current.words }); }}>{#if prefs.current.words}<Eye />{:else}<EyeOff />{/if}Words</button>
      </div>
    {/if}
  {/snippet}
</Session>

{#if editing}<ItemSheet bind:id={editing} among={list} onclose={() => { const index = list.findIndex((other) => other.id === editing); editing = null; if (index >= 0) at = index; }} />{/if}

<style>
  .btn { align-self: flex-start; }
  .cue { font-size: 1.25rem; line-height: 1.35; color: var(--ink-2); }
</style>
