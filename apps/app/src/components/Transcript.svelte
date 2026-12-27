<script lang="ts">
  import { AudioLines, Check, MessageCircleQuestionMark, X } from '@lucide/svelte';
  import { onDestroy, tick, untrack } from 'svelte';
  import { prefersReducedMotion } from 'svelte/motion';
  import { clock } from '../lib/files';
  import { clear, keyboard } from '../lib/keyboard.svelte';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import { player } from '../lib/player.svelte';
  import { addMark, editLine, joinLine, lineAt, newLine, pasteLines, segments, splitLine, wordAt } from '../lib/transcript';
  import type { Clip, Item, Line } from '../lib/types';
  import { History } from '../lib/undo';

  /**
   * A transcript written beside its recording. Each line knows when it was said.
   * Someone can write, replay and mark what they're unsure of without their
   * hands leaving the line they're on.
   */
  let { telling, clip, onkeep }: { telling: Item; clip: Clip | undefined; onkeep: (lineId: string, markId: string) => void } = $props();
  const id = untrack(() => telling.id);
  const empty = [newLine()];

  // The working copy. It only takes in what's stored when nothing here is waiting to be saved, or on its way.
  let lines = $state.raw<Line[]>(untrack(() => telling.lines ?? []));
  /** The lines last handed over to be saved, or taken from what's stored. */
  let settled = untrack(() => telling.lines ?? []);
  let saving = $state(0);
  $effect(() => {
    const theirs = telling.lines ?? [];
    if (saving) return;
    untrack(() => {
      if (lines === settled) lines = settled = theirs;
    });
  });
  const shown = $derived(lines.length ? lines : empty);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let going = Promise.resolve();
  /** Resolves once everything written so far has been saved. */
  export function save(): Promise<void> {
    clearTimeout(timer);
    if (lines !== settled) going = put((settled = lines));
    return going;
  }
  async function put(mine: Line[]) {
    saving++;
    let kept = false;
    await attempt(async () => {
      await library.updateItem(id, () => ({ lines: mine }));
      kept = true;
    });
    // If there was no room, say, the next change tries again, and so does leaving.
    if (!kept && settled === mine) settled = [];
    saving--;
  }
  onDestroy(() => void save());

  const boxes = new Map<string, HTMLTextAreaElement>();
  const box = (line: string) => (node: HTMLTextAreaElement) => {
    boxes.set(line, node);
    return () => boxes.delete(line);
  };

  interface Place {
    lines: Line[];
    line: string;
    caret: number;
  }
  const past = new History<Place>();
  let on = $state('');
  let range = $state.raw({ from: 0, to: 0 });
  const index = $derived(shown.findIndex((line) => line.id === on));
  const line = $derived(shown[index]);
  /** A mark the caret is in, so it can be acted on. */
  const touched = $derived(line?.marks.find((mark) => range.from >= mark.from && range.to <= mark.to));
  const word = $derived(line && !touched ? (range.to > range.from ? range : wordAt(line.text, range.from)) : null);
  /** The words the buttons for this line are about. */
  const phrase = $derived.by(() => {
    const part = touched ?? word;
    return line && part ? line.text.slice(part.from, part.to) : '';
  });

  const place = (): Place => ({ lines: shown, line: on, caret: range.from });
  function change(next: Line[], quick = false) {
    past.note(place(), quick);
    set(next);
  }
  function set(next: Line[]) {
    lines = next;
    clearTimeout(timer);
    timer = setTimeout(save, 700);
  }

  async function focus(lineId: string | undefined, caret: number, end = caret) {
    await tick();
    const node = lineId ? boxes.get(lineId) : undefined;
    if (!node) return;
    node.focus();
    node.setSelectionRange(caret, end);
    select(node);
  }

  const mine = $derived(!!clip && player.current === clip.id);
  const playing = $derived(mine ? lineAt(shown, player.time) : -1);

  /** The moment being heard, if it falls where this line is. */
  function moment(at: number): number | null {
    if (!mine) return null;
    const before = shown.slice(0, at + 1).findLast((entry) => entry.at !== null)?.at ?? -1;
    const after = shown.slice(at + 1).find((entry) => entry.at !== null)?.at ?? Infinity;
    return player.time > before + 0.2 && player.time < after ? Math.round(player.time * 10) / 10 : null;
  }

  function type(at: number, node: HTMLTextAreaElement) {
    const now = shown[at]!;
    let next = editLine(now, node.value);
    // The first words written belong to the start.
    if (at === 0 && now.at === null && !now.text) next = { ...next, at: 0 };
    change(shown.with(at, next), true);
    select(node);
    void tick().then(() => show(node));
  }

  function select(node: HTMLTextAreaElement) {
    range = { from: node.selectionStart, to: node.selectionEnd };
  }

  function revert(to: Place | undefined) {
    if (!to) return;
    on = to.line;
    range = { from: to.caret, to: to.caret };
    set(to.lines);
    void focus(to.line, to.caret);
  }

  function key(event: KeyboardEvent, at: number) {
    const node = event.currentTarget as HTMLTextAreaElement;
    const { selectionStart: from, selectionEnd: to } = node;
    const command = event.metaKey || event.ctrlKey;
    if (event.isComposing) return;
    if (command && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      revert(event.shiftKey ? past.redo(place()) : past.undo(place()));
    } else if (event.ctrlKey && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      revert(past.redo(place()));
    } else if (command || event.altKey) return;
    else if (event.key === 'Enter') {
      event.preventDefault();
      const cut = from === to ? shown : shown.with(at, editLine(shown[at]!, node.value.slice(0, from) + node.value.slice(to)));
      const next = splitLine(cut, at, from, moment(at));
      change(next);
      void focus(next[at + 1]?.id, 0);
    } else if (event.key === 'Backspace' && !from && !to && at) {
      event.preventDefault();
      const { lines: next, caret } = joinLine(shown, at);
      change(next);
      void focus(next[at - 1]?.id, caret);
    } else if (event.key === 'Delete' && from === to && to === node.value.length && at < shown.length - 1) {
      event.preventDefault();
      const { lines: next, caret } = joinLine(shown, at + 1);
      change(next);
      void focus(next[at]?.id, caret);
    } else if ((event.key === 'ArrowUp' || event.key === 'ArrowLeft') && !event.shiftKey && !to && at) {
      event.preventDefault();
      void focus(shown[at - 1]?.id, shown[at - 1]!.text.length);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowRight') && !event.shiftKey && from === node.value.length && at < shown.length - 1) {
      event.preventDefault();
      void focus(shown[at + 1]?.id, 0);
    }
  }

  function paste(event: ClipboardEvent, at: number) {
    const text = event.clipboardData?.getData('text/plain') ?? '';
    if (!/[\r\n]/.test(text.trim())) return;
    event.preventDefault();
    const node = event.currentTarget as HTMLTextAreaElement;
    const { lines: next, index: to, caret } = pasteLines(shown, at, node.selectionStart, node.selectionEnd, text);
    change(next);
    void focus(next[to]?.id, caret);
  }

  function mark() {
    if (!line || !word) return;
    const made = addMark(line, word.from, word.to);
    if (!made) return;
    change(shown.with(index, made.line));
    void focus(line.id, made.mark.to);
  }
  function unmark(lineId: string, markId: string) {
    const at = shown.findIndex((entry) => entry.id === lineId);
    const from = shown[at];
    if (from) change(shown.with(at, { ...from, marks: from.marks.filter((entry) => entry.id !== markId) }));
  }
  const check = (at: number) => change(shown.with(at, { ...shown[at]!, checkedAt: shown[at]!.checkedAt ? null : Date.now() }));

  function hear(entry: Line) {
    if (clip) void player.play(clip, { from: entry.at ?? 0 });
  }

  /** The line someone is in, if they're writing here. */
  const writing = () => [...boxes.values()].find((node) => node === document.activeElement);

  /** Keeps the line being written clear of its buttons, and the next line as well if there's room for it. */
  function show(node = writing(), behavior: ScrollBehavior = 'auto') {
    if (node) clear(node, (window.visualViewport?.height ?? innerHeight) > 540 ? 116 : 64, behavior);
  }
  $effect(() => keyboard.moved(() => show()));

  // A mouse puts someone in a line as it's pressed, a finger only after it lifts. The buttons
  // for the line, and any scrolling, wait until all of that is over, so nothing moves under it.
  let ready = $state(false);
  /** The line that was pressed, until someone has arrived in it. */
  let pressed: HTMLTextAreaElement | null = null;
  let already = false;
  let ending: ReturnType<typeof setTimeout> | undefined;
  function press(node: HTMLTextAreaElement) {
    clearTimeout(ending);
    pressed = node;
    already = node === document.activeElement;
  }
  function release() {
    if (!pressed) return;
    if (!already && pressed === writing()) arrive(pressed);
    // Usually a click is still to come. After a swipe or a long press there's none.
    else ending = setTimeout(() => (pressed && pressed === writing() ? arrive(pressed) : (pressed = null)), 500);
  }
  function arrive(node: HTMLTextAreaElement) {
    const smooth = pressed === node && !prefersReducedMotion.current;
    clearTimeout(ending);
    pressed = null;
    ready = true;
    select(node);
    show(node, smooth ? 'smooth' : 'auto');
  }
  /** However the caret moves (a finger, a handle, a key), the buttons are about where it is now. */
  function moved() {
    const node = writing();
    if (node) select(node);
  }

  // Keeps up with the voice, unless someone is writing or looking around.
  let looking = 0;
  const looked = () => (looking = Date.now());
  $effect(() => {
    const at = playing;
    untrack(() => {
      if (at < 0 || !player.playing || Date.now() - looking < 4000 || [...boxes.values()].includes(document.activeElement as HTMLTextAreaElement)) return;
      const node = boxes.get(shown[at]!.id);
      const spot = node?.getBoundingClientRect();
      if (spot && (spot.top < 120 || spot.bottom > innerHeight - 240)) node!.scrollIntoView({ block: 'center', behavior: prefersReducedMotion.current ? 'auto' : 'smooth' });
    });
  });

  /** Goes to a line, as when following a word back to where it was heard. */
  export function find(lineId: string) {
    const at = shown.findIndex((entry) => entry.id === lineId);
    if (at < 0) return false;
    boxes.get(lineId)?.scrollIntoView({ block: 'center' });
    found = lineId;
    return true;
  }
  let found = $state('');

  /** Messages rise above the buttons for the line being written. */
  const above = () => {
    const { style } = document.documentElement;
    style.setProperty('--tools', '52px');
    return () => void style.removeProperty('--tools');
  };

  export const drop = unmark;
  export const copy = () => shown;
</script>

<svelte:window onwheel={looked} ontouchmove={looked} onpointerup={release} onpointercancel={release} />
<svelte:document onselectionchange={moved} />

<ol class="transcript" aria-label="Transcript">
  {#each shown as entry, at (entry.id)}
    <li class={{ heard: at === playing && mine, on: entry.id === on, found: entry.id === found }}>
      <button class="at nums" disabled={!clip} aria-label="Play from {entry.at === null ? 'the start' : clock(entry.at)}" onclick={() => hear(entry)}>{entry.at === null ? '' : clock(entry.at)}<span class="dot"></span></button>
      <div class="text said">
        <div class="behind" aria-hidden="true">{#each segments(entry) as part, i (i)}{#if part.mark}<mark class={{ kept: part.mark.itemId && library.item(part.mark.itemId) }}>{part.text}</mark>{:else}{part.text}{/if}{/each}{'\u200b'}</div>
        <textarea
          {@attach box(entry.id)} rows="1" dir="auto" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Line {at + 1}{entry.at === null ? '' : `, ${clock(entry.at)}`}" placeholder={shown.length === 1 ? 'Write what you hear' : ''}
          value={entry.text} oninput={(event) => type(at, event.currentTarget)} onkeydown={(event) => key(event, at)} onpaste={(event) => paste(event, at)}
          onpointerdown={(event) => press(event.currentTarget)} onclick={(event) => pressed && arrive(event.currentTarget)}
          onfocus={(event) => { on = entry.id; found = ''; if (pressed !== event.currentTarget) arrive(event.currentTarget); }}
          onselect={moved} onkeyup={moved} onblur={() => void save()}
        ></textarea>
      </div>
      <button class={['check', { checked: entry.checkedAt }]} disabled={!entry.text} aria-pressed={!!entry.checkedAt} aria-label="Line {at + 1} checked with the speaker" title="Checked with the speaker" onclick={() => check(at)}><Check size={18} strokeWidth={2.4} /></button>
    </li>
  {/each}
</ol>

{#if line && ready}
  <!-- Holding on to the text while a button is pressed keeps the caret, and a phone's keyboard, where they were. -->
  <div class="tools" role="toolbar" aria-label="This line" tabindex="-1" onpointerdown={(event) => event.preventDefault()} {@attach above}>
    {#if touched && !(touched.itemId && library.item(touched.itemId))}
      <button class="btn small primary" aria-label="Keep “{phrase}” as a word" onclick={() => { const { id: markId } = touched; void save().then(() => onkeep(line.id, markId)); }}><span>Keep “<span class="phrase">{phrase}</span>”<span class="roomy">{' '}as a word</span></span></button>
      <!-- The words stay selected, to be marked again a little differently. -->
      <button class="btn small" onclick={() => { const { id: markId, from, to } = touched; unmark(line.id, markId); void focus(line.id, from, to); }}><X />Unmark</button>
    {:else if touched}
      <button class="btn small primary" aria-label="Open “{phrase}”" onclick={() => onkeep(line.id, touched.id)}><span>Open “<span class="phrase">{phrase}</span>”</span></button>
    {:else}
      <button class={['btn', 'small', 'ask', { none: !word }]} disabled={!word} aria-label={word ? `Ask about “${phrase}”` : undefined} onclick={mark}><MessageCircleQuestionMark />{#if word}<span>Ask about “<span class="phrase">{phrase}</span>”</span>{:else}Ask about a word{/if}</button>
    {/if}
    {#if !touched && mine && Math.abs((line.at ?? -9) - player.time) > 0.3}<button class="btn small" aria-label="Starts at {clock(player.time)}" onclick={() => change(shown.with(index, { ...line, at: Math.round(player.time * 10) / 10 }))}><AudioLines /><span class={{ roomy: touched || word }}>Starts at</span><span class="nums">{clock(player.time)}</span></button>{/if}
    <button class="btn small quiet done" aria-label="Done writing" onclick={() => { boxes.get(on)?.blur(); on = ''; ready = false; }}>Done</button>
  </div>
{/if}

<style>
  .transcript { display: grid; align-content: start; }
  li { position: relative; display: grid; grid-template-columns: 56px minmax(0, 1fr) 44px; align-items: start; border-radius: 14px; scroll-margin-block: 100px 260px; transition: background-color 0.28s ease-out; content-visibility: auto; contain-intrinsic-size: auto 48px; }
  .heard { background: var(--gold-soft); }
  .found { background: var(--sunken); }
  .at { position: relative; min-height: 48px; padding: 0 4px 0 12px; border-radius: 14px; font-size: min(0.875rem, 18px); font-weight: 500; color: var(--ink-2); text-align: left; }
  .dot { position: absolute; left: 14px; top: 21px; width: 6px; height: 6px; border-radius: 50%; background: rgb(28 26 24 / 0.2); }
  .at:not(:empty):has(+ .text) .dot { display: none; }
  .text { position: relative; font-size: 1.3125rem; font-weight: 400; line-height: 1.6; }
  .behind, textarea { padding: 7px 8px 7px !important; font: inherit; letter-spacing: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .behind { min-height: 48px; color: transparent; }
  textarea { position: absolute; inset: 0; width: 100%; height: 100%; min-height: 0; background: none; box-shadow: none; border-radius: 14px !important; resize: none; overflow: hidden; font-size: inherit; line-height: inherit; }
  textarea:focus-visible { box-shadow: none !important; }
  .on { background: var(--raised); }
  .on.heard { background: var(--gold-soft); }
  mark { color: transparent; background: var(--gold); border-radius: 5px; box-shadow: 0 0 0 2px var(--gold); }
  mark.kept { background: none; border-radius: 0; box-shadow: inset 0 -2px 0 var(--ink); }
  .check { display: grid; place-items: center; width: 44px; height: 48px; border-radius: 14px; color: rgb(28 26 24 / 0.22); transition: color 0.14s ease-out, scale 0.14s ease-out; }
  .check:active { scale: 0.9; }
  .check:disabled { visibility: hidden; }
  .checked { color: var(--teal); }
  .tools { position: fixed; z-index: 5; inset: auto var(--to, 0) calc(var(--floor, 150px) + var(--keyboard, 0px) - 8px) var(--from, 0); display: flex; justify-content: safe center; gap: 6px; width: max-content; max-width: 100vw; margin-inline: auto; padding: 6px; overflow-x: auto; scrollbar-width: none; border-radius: 28px; animation: rise 0.42s var(--settle); }
  .tools .btn { flex: none; gap: 8px; box-shadow: var(--lift); }
  .phrase { display: inline-block; max-width: 11em; overflow: hidden; text-overflow: ellipsis; vertical-align: bottom; }
  .tools .btn:not(.primary, .ask) { background: var(--raised); }
  .ask { background: var(--gold); }
  .tools .btn:disabled { opacity: 1; color: rgb(28 26 24 / 0.5); }
  @media (hover: hover) { .check:hover { color: var(--ink); } .checked:hover { color: var(--teal); } .at:hover { color: var(--ink); } .ask:hover:not(:disabled) { background: #f4bf45; } }
  @media (forced-colors: active) { .behind, textarea { forced-color-adjust: none; } textarea { color: CanvasText; } mark { background: none; box-shadow: inset 0 -3px 0 Highlight; } .heard { outline: 2px solid Highlight; outline-offset: -2px; } }
  @media (max-width: 699px) {
    li { grid-template-columns: 46px minmax(0, 1fr) 40px; margin-inline: -8px; }
    .at { padding-left: 8px; font-size: min(0.8125rem, 15px); }
    .dot { left: 10px; }
    .check { width: 40px; }
    .roomy, .none { display: none; }
    .tools { gap: 5px; }
    .tools .btn { padding-inline: 12px; }
    .phrase { max-width: 7.5em; }
    .text { font-size: 1.25rem; }
  }
</style>
