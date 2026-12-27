<script lang="ts">
  import { ArrowRight, Check, Clock3, Pencil } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import Bookmark from '../../components/Bookmark.svelte';
  import Disc from '../../components/Disc.svelte';
  import Finish from '../../components/Finish.svelte';
  import Glyph from '../../components/Glyph.svelte';
  import Session from '../../components/Session.svelte';
  import Spread from '../../components/Spread.svelte';
  import Steps from '../../components/Steps.svelte';
  import Write from '../../components/Write.svelte';
  import { clock } from '../../lib/files';
  import { library } from '../../lib/library.svelte';
  import { attempt, writes } from '../../lib/notice.svelte';
  import { player } from '../../lib/player.svelte';
  import type { Pool } from '../../lib/pool';
  import { editLine, endOf } from '../../lib/transcript';
  import { isChecked, type Line } from '../../lib/types';

  /**
   * What's written, read back to the speaker. Only they can say it's right, and
   * only for exactly what is on the screen.
   */
  let { pool }: { pool: Pool } = $props();
  interface Entry {
    item: string;
    /** For a story, the line in its transcript. */
    line?: string;
  }
  const lineOf = ({ item, line }: Entry) => library.item(item)?.lines?.find((entry) => entry.id === line);
  const entries = untrack((): Entry[] => [
    ...(pool.lesson ? library.tellingsOf(pool.lesson.id) : []).flatMap((telling) => (telling.lines ?? []).filter((line) => line.text).map((line) => ({ item: telling.id, line: line.id }))),
    ...pool.items.filter((item) => item.expression || library.mainClip(item)).map((item) => ({ item: item.id })),
  ]);
  const checked = (entry: Entry) => (entry.line ? !!lineOf(entry)?.checkedAt : !!library.item(entry.item) && isChecked(library.item(entry.item)!));
  const next = (after: number) => entries.findIndex((entry, index) => index > after && !checked(entry));

  let at = $state(untrack(() => Math.max(0, next(-1))));
  let from = $state(1);
  let over = $state(false);
  let box = $state<HTMLTextAreaElement>();
  const entry = $derived(entries[at]);
  const item = $derived(library.item(entry?.item));
  const line = $derived(entry?.line ? lineOf(entry) : undefined);
  const clip = $derived(item && library.mainClip(item));
  const count = $derived(entries.filter(checked).length);
  const written = $derived(line ? line.text : (item?.expression ?? ''));
  let typed = $state.raw<{ at: number; text: string }>();
  /** What's in the box now, which may be a moment ahead of what's saved. */
  const draft = $derived(typed?.at === at ? typed.text : written);
  const right = $derived(!!entry && checked(entry) && draft.trim() === written);

  function hear() {
    if (!clip) return;
    if (player.isOn(clip.id)) return player.stop();
    const lines = item?.lines ?? [];
    void player.play(clip, line ? { from: line.at ?? 0, to: endOf(lines, lines.indexOf(line)) } : {});
  }

  function go(to: number) {
    player.stop();
    from = Math.sign(to - at) || 1;
    if (to < 0) return;
    if (to >= entries.length) over = true;
    else at = to;
  }

  const patch = (id: string, lineId: string, change: (line: Line) => Line) => attempt(() => library.updateItem(id, (now) => ({ lines: now.lines?.map((other) => (other.id === lineId ? change(other) : other)) })));

  let timer: ReturnType<typeof setTimeout> | undefined;
  async function confirm() {
    if (!entry || !draft.trim()) return;
    // Whatever was just typed is saved first, so the check is for these words.
    (document.activeElement as HTMLElement | null)?.blur();
    const { item: id, line: lineId } = entry;
    const value = !right;
    if (lineId) await patch(id, lineId, (now) => ({ ...now, checkedAt: value ? Date.now() : null }));
    else await attempt(() => library.check(id, value));
    clearTimeout(timer);
    if (value) timer = setTimeout(() => go(at + 1), 650);
  }
  $effect(() => () => clearTimeout(timer));
</script>

{#snippet verdict()}
  <p class={['verdict', { sure: right }]} aria-live="polite">{#if right}<Check size={18} strokeWidth={2.6} />Checked with the speaker{:else}Read it back. Is that how they’d say it?{/if}</p>
{/snippet}

<Session title={pool.name} back={pool.back} keys={over ? {} : { ' ': hear, Enter: () => void confirm(), ArrowRight: () => go(at + 1), ArrowLeft: () => go(at - 1) }}>
  {#snippet progress()}{#if !over}<Steps {at} of={entries.length} marks={entries.map((other) => (checked(other) ? 'right' : ''))} label="{at + 1} of {entries.length}, {count} checked" />{/if}{/snippet}
  {#snippet options()}{#if !over && item && !line}<Bookmark {item} />{/if}{/snippet}

  {#if over || !item || !entry}
    <Finish title={count === entries.length ? 'Everything is checked' : `${count} of ${entries.length} checked`}>
      {count === entries.length ? 'If you change how something is written, it will wait here to be checked again.' : 'The rest will be here when you’re next together.'}
      {#snippet actions()}
        {#if count < entries.length}<button class="btn" onclick={() => { over = false; at = Math.max(0, next(-1)); }}>Check the rest</button>{/if}
        <a class="btn primary" href={pool.back}>Done</a>
      {/snippet}
    </Finish>
  {:else if line}
    <div class="line">
      {#key line.id}
        <p class="soft nums">{item.cue}{line.at === null ? '' : `, ${clock(line.at)}`}</p>
        <Write said large bind:element={box} lines={3} maxlength={5000} hideLabel value={line.text} label="What was said" oninput={(text) => (typed = { at, text })} onsave={(value) => void patch(entry.item, entry.line!, (now) => editLine(now, value))} />
        {@render verdict()}
      {/key}
    </div>
  {:else}
    <Spread {item} {from}>
      {#key item.id}
        {#if library.pictureOf(item)}<h2 dir="auto">{library.cueOf(item) || 'No reminder yet'}</h2>{/if}
        <Write said large bind:element={box} value={item.expression} label={library.passOf(item) ?? 'What they say'} placeholder="Write it as you hear it" oninput={(text) => (typed = { at, text })} onsave={writes(item.id, 'expression')} />
        {@render verdict()}
      {/key}
    </Spread>
  {/if}

  {#snippet dock()}
    {#if !over && item}
      <div class="left">
        <button class="tool" disabled={!at} onclick={() => go(at - 1)}><Glyph name="previous" size={22} />Previous</button>
        <button class="tool" disabled={!clip} onclick={hear}><Glyph name={player.isOn(clip?.id) ? 'stop' : 'play'} size={22} />{player.isOn(clip?.id) ? 'Stop' : 'Hear it'}</button>
      </div>
      <Disc tone={right ? 'ink' : 'teal'} label={right ? 'Take back the check' : 'That’s right'} disabled={!draft.trim()} onclick={confirm}><Check size={36} strokeWidth={2.8} /></Disc>
      <div class="right">
        <button class="tool" onclick={() => { box?.focus(); box?.select(); }}><Pencil />Fix it</button>
        <button class="tool" onclick={() => go(at + 1)}>{#if right}<ArrowRight />Next{:else}<Clock3 />Later{/if}</button>
      </div>
    {/if}
  {/snippet}
</Session>

<style>
  h2 { font-size: clamp(1.5rem, 1.2rem + 1.2vw, 2.125rem); line-height: 1.12; letter-spacing: -0.03em; overflow-wrap: anywhere; }
  .line { flex: 1; display: flex; flex-direction: column; justify-content: safe center; gap: 16px; width: min(100%, 720px); margin-inline: auto; overflow-y: auto; padding: 6px; }
  .verdict { display: flex; gap: 8px; color: var(--ink-2); }
  .verdict :global(svg) { margin-top: calc((1lh - 18px) / 2); }
  .sure { color: var(--teal); font-weight: 550; }
</style>
