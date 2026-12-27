<script lang="ts">
  import { ArrowLeftRight, Eye, EyeOff } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import Bookmark from '../../components/Bookmark.svelte';
  import Disc from '../../components/Disc.svelte';
  import Face from '../../components/Face.svelte';
  import Session from '../../components/Session.svelte';
  import Speed from '../../components/Speed.svelte';
  import { library } from '../../lib/library.svelte';
  import { squares } from '../../lib/pack';
  import { player } from '../../lib/player.svelte';
  import type { Pool } from '../../lib/pool';
  import { prefs } from '../../lib/prefs.svelte';
  import type { Item } from '../../lib/types';

  /** Tap from one sound to another, as quickly as you like. A new one takes over at once. */
  let { pool }: { pool: Pool } = $props();
  const ids = untrack(() => pool.heard.map((item) => item.id));
  const list = $derived(ids.flatMap((id) => library.item(id) ?? []));
  /** The last two that were tapped, the newest second. */
  let pair = $state.raw<string[]>([]);
  const [other, last] = $derived(pair.length > 1 ? pair : [undefined, pair[0]]);

  function play(item: Item) {
    const clip = library.mainClip(item);
    if (!clip) return;
    if (last !== item.id) pair = [...pair, item.id].slice(-2);
    void player.play(clip);
  }
  function swap() {
    const item = library.item(other);
    if (!item) return;
    pair = [last!, other!];
    void player.play(library.mainClip(item)!);
  }
  const playing = $derived(player.isOn(library.mainClip(library.item(last) ?? list[0]!)?.id));
  const progress = $derived(playing && player.length ? player.time / player.length : 0);

  let width = $state(0);
  let height = $state(0);
  const gap = $derived(width < 600 ? 14 : 18);
  const longest = $derived(Math.max(0, ...list.map((item) => item.expression.length)));
  /** On a phone held sideways, the picture has to say it. */
  const cued = $derived(height > 240 && list.some((item) => library.pictureOf(item) && library.cueOf(item)));
  /** Two lines at most for what's said, one for what it means. */
  const under = $derived((size: number) => (prefs.current.words ? 8 + (longest && (longest * 9.5 > size ? 50 : 25)) + (cued ? 20 : 0) : 0));
  const box = $derived(squares(list.length, width - 16, height - 16, gap, under, width < 600 || height < 320 ? 100 : 132));

  const STEP = 48;
  let limit = $state(STEP);
  const more = (node: Element) => {
    const watch = new IntersectionObserver(([entry]) => entry?.isIntersecting && (limit += STEP), { rootMargin: '900px' });
    watch.observe(node);
    return () => watch.disconnect();
  };
  const keys = $derived(Object.fromEntries(list.slice(0, 9).map((item, i) => [String(i + 1), () => play(item)])));
</script>

<Session title={pool.name} back={pool.back} keys={{ ...keys, ' ': swap, h: () => prefs.set({ words: !prefs.current.words }) }}>
  {#snippet options()}{#if library.item(last)}<Bookmark item={library.item(last)!} />{/if}{/snippet}
  <div class="stage" bind:clientWidth={width} bind:clientHeight={height}><ul style:grid-template-columns="repeat({box.columns}, {box.size}px)" style:gap="{gap}px">
    {#each list.slice(0, limit) as item, n (item.id)}
      {const on = $derived(item.id === last && playing)}
      {const name = $derived(library.cueOf(item) || item.expression || 'Untitled')}
      <li class="rise" style:--n={Math.min(n, 10)}>
        <button class={{ on, last: item.id === last, other: item.id === other }} aria-label="Play {name}" aria-current={item.id === last ? 'true' : undefined} onclick={() => play(item)}>
          <span class="face"><Face {item} keep /></span>
          {#if on}<span class="bar"><span style:width="{progress * 100}%"></span></span>{/if}
        </button>
        {#if prefs.current.words}<span class="words">{#if item.expression}<span class="said" dir="auto">{item.expression}</span>{/if}{#if cued && library.pictureOf(item) && library.cueOf(item)}<span class="soft small" dir="auto">{library.cueOf(item)}</span>{/if}</span>{/if}
      </li>
    {/each}
    {#if list.length > limit}<li class="more" {@attach more}></li>{/if}
  </ul></div>

  {#snippet above()}
    <p class={['pair', { soft: !other }]} aria-live="polite">
      {#if other}{#each [other, last] as id, i (i)}{const item = $derived(library.item(id))}{#if i}<ArrowLeftRight size={17} />{/if}<span class={{ said: item?.expression && prefs.current.words, soft: !i }} dir="auto">{(prefs.current.words && item?.expression) || (item && library.cueOf(item)) || 'Untitled'}</span>{/each}
      {:else}{last ? 'Now tap another' : 'Tap two, then go back and forth'}{/if}
    </p>
  {/snippet}

  {#snippet dock()}
    <div class="left"><Speed /></div>
    <Disc label="Play the other one" disabled={!other} onclick={swap}><ArrowLeftRight size={34} strokeWidth={2.2} /></Disc>
    <div class="right"><button class="tool" aria-pressed={!prefs.current.words} onclick={() => prefs.set({ words: !prefs.current.words })}>{#if prefs.current.words}<Eye />{:else}<EyeOff />{/if}Words</button></div>
  {/snippet}
</Session>

<style>
  .stage { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; }
  ul { display: grid; align-content: safe center; justify-content: center; min-height: 100%; padding: 8px; }
  li { display: grid; gap: 8px; align-content: start; }
  li button { position: relative; display: block; width: 100%; aspect-ratio: 1; border-radius: var(--round); transition: scale 0.32s var(--settle); }
  li button:active { scale: 0.97; }
  .face { display: block; height: 100%; border-radius: inherit; }
  li button::after { content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; transition: box-shadow 0.14s ease-out; }
  .last::after { box-shadow: 0 0 0 3px var(--paper), 0 0 0 7px var(--gold); }
  .other::after { box-shadow: 0 0 0 3px var(--paper), 0 0 0 6px rgb(28 26 24 / 0.3); }
  .bar { position: absolute; inset: auto 12px 12px; height: 6px; border-radius: 3px; background: rgb(251 250 245 / 0.75); overflow: hidden; }
  .bar span { display: block; height: 100%; background: var(--ink); }
  .pair { display: flex; align-items: center; justify-content: center; gap: 10px; min-height: 32px; max-width: 100%; }
  .pair span { overflow: hidden; max-width: 16em; text-overflow: ellipsis; white-space: nowrap; }
  .pair .said { font-size: 1.375rem; line-height: 1.35; }
  .words { display: grid; line-height: 1.25; text-align: center; }
  .words > * { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
  .words > .soft { -webkit-line-clamp: 1; line-clamp: 1; }
  .said { font-size: 1.25rem; }
  .more { height: 1px; }
  @media (max-width: 480px) { .words .said { font-size: 1.125rem; } .pair span { max-width: 38vw; } }
</style>
