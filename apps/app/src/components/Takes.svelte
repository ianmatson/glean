<script lang="ts">
  import { Trash2 } from '@lucide/svelte';
  import { cubicOut } from 'svelte/easing';
  import { prefersReducedMotion } from 'svelte/motion';
  import { slide } from 'svelte/transition';
  import { clock } from '../lib/files';
  import { library } from '../lib/library.svelte';
  import { attempt, discard } from '../lib/notice.svelte';
  import { player } from '../lib/player.svelte';
  import type { Clip, Item } from '../lib/types';
  import Hear from './Hear.svelte';

  /** Every take that was kept. One of them is the one to practice with. */
  let { item, on = 'paper' }: { item: Item; on?: 'paper' | 'raised' } = $props();
  const clips = $derived(library.clipsOf(item.id));
  const main = $derived(library.mainClip(item));
  const takes = $derived(clips.filter((clip) => clip.source === 'recorded'));
  const group = $props.id();
  const name = (clip: Clip) => (clip.source === 'sample' ? 'Sample' : clip.source === 'imported' ? 'Imported' : `Take ${takes.length - takes.indexOf(clip)}`);
  const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
  const older = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const when = (at: number) => (new Date(at).getFullYear() === new Date().getFullYear() ? day : older).format(at);
  const about = (clip: Clip) => [clip.seconds ? clock(clip.seconds) : '', clip.createdAt ? when(clip.createdAt) : ''].filter(Boolean).join(', ');

  function remove(clip: Clip) {
    if (player.current === clip.id) player.stop();
    void discard(`${name(clip)} deleted.`, () => library.deleteClip(clip.id));
  }
</script>

<ul>
  {#each clips as clip (clip.id)}
    <li class="rise" transition:slide={{ duration: prefersReducedMotion.current ? 0 : 340, easing: cubicOut }}>
      <Hear {clip} name={name(clip)} {on} />
      <label>
        <span class="about"><b>{name(clip)}</b><span class="soft small">{about(clip)}</span></span>
        {#if clips.length > 1}
          <span class="use">{clip.id === main?.id ? 'In use' : 'Use'}</span>
          <input type="radio" name={group} class="hidden" aria-label="Use {name(clip)}" checked={clip.id === main?.id} onchange={() => attempt(() => library.updateItem(item.id, () => ({ mainClipId: clip.id })))} />
        {/if}
      </label>
      <button class="round small" aria-label="Delete {name(clip)}" onclick={() => remove(clip)}><Trash2 /></button>
    </li>
  {/each}
</ul>

<style>
  ul { display: grid; gap: 4px; }
  li { display: flex; align-items: center; gap: 12px; }
  label { flex: 1; display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 48px; position: relative; }
  label:has(input) { cursor: pointer; }
  .about { display: grid; line-height: 1.3; }
  .use { min-width: 68px; padding: 6px 13px; border-radius: 16px; font-size: 0.875rem; font-weight: 550; text-align: center; color: var(--ink-2); }
  label:has(:checked) .use { background: var(--gold-soft); color: var(--ink); }
  label:has(:focus-visible) .use { outline: 3px solid var(--ink); outline-offset: 1px; }
  @media (hover: hover) { label:hover :not(:checked) ~ .use, label:not(:has(:checked)):hover .use { background: var(--paper); color: var(--ink); } }
</style>
