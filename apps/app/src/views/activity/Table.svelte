<script lang="ts">
  import { Check, Ellipsis, Grid2x2, Layers, Minus, Plus, Pointer, Shuffle, Undo2, X } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import AddPictures from '../../components/AddPictures.svelte';
  import Bookmark from '../../components/Bookmark.svelte';
  import Disc from '../../components/Disc.svelte';
  import Face from '../../components/Face.svelte';
  import Menu from '../../components/Menu.svelte';
  import Session from '../../components/Session.svelte';
  import { library } from '../../lib/library.svelte';
  import { attempt } from '../../lib/notice.svelte';
  import { once } from '../../lib/once';
  import { pack, rowsOf } from '../../lib/pack';
  import type { Pool } from '../../lib/pool';
  import { prefs } from '../../lib/prefs.svelte';
  import { shuffle } from '../../lib/quiz';
  import type { Item } from '../../lib/types';
  import { stayAwake } from '../../lib/wake';

  /** Pictures between two people. Nothing here says the word: that's the speaker's part. */
  let { pool }: { pool: Pool } = $props();
  const lesson = $derived(pool.lesson);
  const ordered = $derived(lesson?.level === 'routines');
  const items = $derived(pool.items);

  let mine = $state.raw<string[]>([]); // for a table that isn't a lesson's, so isn't remembered
  const laid = $derived.by(() => {
    const kept = (lesson?.table ?? mine).flatMap((id) => items.find((item) => item.id === id) ?? []);
    const out = kept.length ? kept : items.slice(0, 2);
    return ordered ? out.toSorted((a, b) => a.order - b.order) : out;
  });
  const waiting = $derived(items.filter((item) => !laid.includes(item)));

  async function lay(next: Item[]) {
    const ids = next.map((item) => item.id);
    if (lesson) await attempt(() => library.updateLesson(lesson.id, () => ({ table: ids })));
    else mine = ids;
  }
  const add = () => waiting[0] && lay([...laid, waiting[0]]);
  const next = () => (waiting.length || ordered ? add() : mix());
  const remove = (item = laid.at(-1)) => {
    open = null;
    if (item && laid.length > 1) void lay(laid.filter((other) => other !== item));
  };
  function mix() {
    open = null;
    if (laid.length < 2) return;
    // Mixing two could leave them where they were, which looks broken.
    let next = shuffle(laid);
    while (next.every((item, i) => item === laid[i])) next = shuffle(laid);
    void lay(next);
  }

  // Where everything goes

  let width = $state(0);
  let height = $state(0);
  const gap = $derived(width < 600 ? 10 : 18);
  const box = $derived(prefs.current.across ? rowsOf(prefs.current.across, width, height, gap) : pack(laid.length, width, height, gap));
  const rows = $derived(Math.ceil(laid.length / box.columns));
  const deep = $derived(rows * box.height + (rows - 1) * gap);
  const spots = $derived(
    laid.map((_, i) => {
      const row = Math.floor(i / box.columns);
      const inRow = Math.min(box.columns, laid.length - row * box.columns);
      const start = (width - inRow * box.width - (inRow - 1) * gap) / 2;
      return { x: start + (i % box.columns) * (box.width + gap), y: Math.max(0, (height - deep) / 2) + row * (box.height + gap) };
    }),
  );
  // A picture moved within the page can't glide, so the page order only catches
  // up with the table once everything has settled.
  let settled = $state.raw<string[]>([]);
  const drawn = $derived.by(() => {
    const rank = ({ item, i }: { item: Item; i: number }) => (settled.includes(item.id) ? settled.indexOf(item.id) : settled.length + i);
    return laid.map((item, i) => ({ item, i })).sort((a, b) => rank(a) - rank(b));
  });
  $effect(() => {
    const ids = laid.map((item) => item.id);
    const timer = setTimeout(() => (settled = ids), untrack(() => settled.length) ? 650 : 0);
    return () => clearTimeout(timer);
  });
  let stage = $state<HTMLElement>();
  $effect(() => {
    if (laid.length && deep > height) stage?.scrollTo({ top: deep, behavior: 'smooth' });
  });

  // A tap says what the picture was meant to be, for whoever took it

  let open = $state<string | null>(null);

  // Pointing: the speaker says one, the learner points, and the speaker says if that was it

  let pointing = $state(false);
  let guess = $state<string | null>(null);
  let other = $state(false);
  let shown = $state<{ id: string; right: boolean } | null>(null);
  let tally = $state({ right: 0, missed: 0 });
  let timer: ReturnType<typeof setTimeout> | undefined;

  function point(on: boolean) {
    pointing = on;
    open = guess = shown = null;
    other = false;
    tally = { right: 0, missed: 0 };
  }

  function answer(id: string, right: boolean) {
    void attempt(() => library.answer(id, right));
    if (right) tally.right++;
    else tally.missed++;
    guess = null;
    other = false;
    shown = { id, right };
    clearTimeout(timer);
    timer = setTimeout(() => (shown = null), right ? 900 : 2200);
  }

  function tap(item: Item) {
    if (!pointing) return void (open = open === item.id ? null : item.id);
    shown = null;
    if (other) answer(item.id, false);
    else guess = guess === item.id ? null : item.id;
  }

  $effect(() => stayAwake());
  $effect(() => () => clearTimeout(timer));
</script>

<Session
  title={pool.name} back={pool.back}
  keys={{ ' ': next, Enter: next, ArrowRight: add, ArrowLeft: () => remove(), s: mix, p: () => point(!pointing), Escape: () => (open = guess = null) }}
>
  {#snippet options()}
    <Menu aria-label="More">
      {#snippet trigger()}<Ellipsis />{/snippet}
      {#snippet children(close)}
        {#if lesson}<AddPictures class="menu-item" label="Add new pictures" onpicture={(image, cue) => library.addItem(lesson.id, { image, cue, onTable: true })} />{/if}
        <button role="menuitem" disabled={!waiting.length} onclick={() => { close(); void lay([...laid, ...waiting]); }}><Layers />Lay everything out</button>
        <button role="menuitem" onclick={() => { close(); open = null; void lay(items.slice(0, 2)); }}><Undo2 />Start again with two</button>
      {/snippet}
    </Menu>
  {/snippet}

  <div class="stage" bind:this={stage} bind:clientWidth={width} bind:clientHeight={height} role="group" aria-label="The table">
    <!-- Not before there's a size to lay them out in, or they'd grow out of the corner. -->
    {#if width}<ul style:height={deep > height ? `${deep}px` : '100%'}>
      {#each drawn as { item, i } (item.id)}
        {const spot = $derived(spots[i]!)}
        {const cue = $derived(library.cueOf(item))}
        <li {@attach once} style:width="{box.width}px" style:height="{box.height}px" style:transform="translate({spot.x}px, {spot.y}px)" class={{ tight: box.width < 128, picked: guess === item.id, faded: !!guess && !other && guess !== item.id, hit: shown?.id === item.id && shown.right, was: shown?.id === item.id && !shown.right }}>
          <button class="tile" aria-pressed={pointing ? guess === item.id : open === item.id} aria-label={cue || item.expression || `Picture ${i + 1}`} onclick={() => tap(item)}><Face {item} size="whole" keep /></button>
          {#if ordered}<span {@attach once} class="number nums">{i + 1}</span>{/if}
          {#if shown?.id === item.id && shown.right}<span {@attach once} class="badge"><Check strokeWidth={3} /></span>{/if}
          {#if open === item.id || (shown?.id === item.id && !shown.right)}
            <span {@attach once} class="name" dir="auto">{cue || 'No reminder yet'}</span>
            {#if open === item.id}<span {@attach once} class="corner"><Bookmark {item} filled />{#if laid.length > 1}<button class="round filled" aria-label="Take {cue || 'it'} off the table" onclick={() => remove(item)}><X /></button>{/if}</span>{/if}
          {/if}
        </li>
      {/each}
    </ul>{/if}
  </div>

  {#snippet above()}
    {#if pointing}
      <div class="ask" aria-live="polite">
        {#if other}<p>Which one was it?</p><button class="btn small quiet" onclick={() => { other = false; guess = null; }}>Never mind</button>
        {:else if guess}<p>Was that it?</p><button class="btn small teal" onclick={() => answer(guess!, true)}><Check />Yes</button><button class="btn small" onclick={() => (other = true)}>No, another one</button>
        {:else}<p>Listen, then tap what you hear.</p>{#if tally.right + tally.missed}<span class="tally nums">{tally.right} of {tally.right + tally.missed}</span>{/if}{/if}
      </div>
    {/if}
  {/snippet}

  {#snippet dock()}
    <div class="left">
      <button class="tool" disabled={laid.length < 2} onclick={() => remove()}><Minus />Take off</button>
      {#if !ordered}<button class="tool" disabled={laid.length < 2} onclick={mix}><Shuffle />Mix</button>{/if}
    </div>
    <!-- Once everything is out, going round again in a new order is what comes next. -->
    {#if waiting.length || ordered}<Disc tone="ink" label="Add the next one" disabled={!waiting.length} onclick={add}><Plus size={34} strokeWidth={2.2} /></Disc>
    {:else}<Disc tone="ink" label="Mix them up" disabled={laid.length < 2} onclick={mix}><Shuffle size={30} strokeWidth={2.2} /></Disc>{/if}
    <div class="right">
      <Menu class="tool" aria-label="Size">
        {#snippet trigger()}<Grid2x2 />Size{/snippet}
        {#snippet children(close)}
          {#each [0, 1, 2, 3, 4, 5, 6] as across (across)}<button role="menuitemradio" aria-checked={prefs.current.across === across} onclick={() => { prefs.set({ across }); close(); }}><span>{across ? `${across} in a row` : 'Fit them all'}</span></button>{/each}
        {/snippet}
      </Menu>
      <button class="tool" aria-pressed={pointing} onclick={() => point(!pointing)}><Pointer />Point</button>
    </div>
  {/snippet}
</Session>

<style>
  .stage { flex: 1; min-height: 0; margin-top: 6px; overflow-y: auto; scrollbar-width: none; border-radius: 20px; }
  ul { position: relative; }
  li { position: absolute; left: 0; top: 0; border-radius: clamp(14px, 2vw, 24px); transition: transform 0.52s var(--settle), width 0.52s var(--settle), height 0.52s var(--settle), opacity 0.2s ease-out; animation: put 0.52s var(--land) backwards; }
  @keyframes put { from { opacity: 0; scale: 0.86; } }
  .tile { display: block; width: 100%; height: 100%; border-radius: inherit; }
  .tile:focus-visible { outline-offset: -6px; box-shadow: inset 0 0 0 9px var(--paper); }
  .faded { opacity: 0.32; }
  li::after { content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; transition: box-shadow 0.2s ease-out; }
  li:has(.tile[aria-pressed='true'])::after { box-shadow: inset 0 0 0 5px var(--ink), inset 0 0 0 8px var(--paper); }
  .hit::after { box-shadow: inset 0 0 0 7px var(--teal), inset 0 0 0 10px var(--paper); }
  .was::after { box-shadow: inset 0 0 0 5px var(--ink), inset 0 0 0 8px var(--paper); }
  .badge { position: absolute; right: clamp(9px, 1.4vw, 18px); top: clamp(9px, 1.4vw, 18px); display: grid; place-items: center; width: clamp(40px, 5vw, 60px); height: clamp(40px, 5vw, 60px); border-radius: 50%; background: var(--teal); color: #fff; box-shadow: 0 0 0 3px var(--paper); animation: land 0.42s var(--land); }
  .badge :global(svg) { width: 54%; height: 54%; }
  .number { position: absolute; left: 14px; top: 14px; display: grid; place-content: center; min-width: 34px; height: 34px; padding-inline: 9px; border-radius: 17px; background: var(--raised); font-weight: 600; pointer-events: none; animation: appear 0.2s 0.4s ease-out backwards; }
  .name { position: absolute; left: 50%; bottom: 16px; translate: -50%; width: max-content; max-width: calc(100% - 28px); padding: 7px 18px 8px; border-radius: 22px; background: var(--raised); font-weight: 600; line-height: 1.25; text-align: center; pointer-events: none; animation: rise 0.42s var(--settle); }
  .corner { position: absolute; right: 14px; top: 14px; display: flex; gap: 6px; animation: appear 0.2s ease-out; }
  .corner :global(.round) { background: var(--raised); }
  .tight .corner { right: 6px; top: 6px; gap: 4px; }
  .tight .corner :global(.round) { width: 40px; height: 40px; }
  .tight .name { bottom: 8px; max-width: calc(100% - 12px); padding: 4px 11px 5px; font-size: 0.875rem; }
  .tight .number { left: 7px; top: 7px; min-width: 26px; height: 26px; padding-inline: 7px; font-size: 0.8125rem; }
  .ask { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px; min-height: 44px; }
  .ask p { padding-right: 6px; font-weight: 550; }
  .tally { padding: 5px 13px; border-radius: 16px; background: var(--sunken); font-size: 0.9375rem; font-weight: 550; }
</style>
