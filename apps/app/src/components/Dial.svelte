<script lang="ts">
  import { player } from '../lib/player.svelte';
  import type { Clip } from '../lib/types';
  import { sampleVoice, ticks, voiceOf, type Voice } from '../lib/voice';

  interface Props {
    /** Without one the dial is a blank, not a button. */
    clip?: Clip;
    /** What it plays, for "Play …" and "Stop …". */
    name?: string;
    /** Overrides the two spoken labels. */
    label?: string;
    size?: 'small' | 'large';
    /** Play something other than the clip alone, such as saying a question again. */
    onplay?: () => void;
  }
  let { clip, name = '', label, size = 'small', onplay }: Props = $props();

  const playing = $derived(!!clip && player.current === clip.id);
  const count = $derived(size === 'large' ? 120 : 48);
  let decoded = $state.raw<Voice | null>(null);
  const voice = $derived(clip ? (sampleVoice(clip) ?? decoded) : null);
  const marks = $derived(ticks(voice, count, 31, 2, 18));

  $effect(() => {
    decoded = null;
    if (!clip || sampleVoice(clip)) return;
    let live = true;
    void voiceOf(clip).then((found) => live && (decoded = found));
    return () => (live = false);
  });
</script>

{#snippet face()}
  <svg viewBox="0 0 100 100" aria-hidden="true">
    <path class="marks" d={marks} />
    <circle class="disc" cx="50" cy="50" r="26" />
    {#if playing}<g class="hand" transform="rotate({player.progress * 360} 50 50)"><path d="M50 50V1.5" /></g>{/if}
    {#if clip}
      <circle class="hub" cx="50" cy="50" r="10" />
      {#if playing}<path class="sign" d="M46.2 46.2h7.6v7.6h-7.6z" />{:else}<path class="sign" d="M47 44.9v10.2l8.4-5.1z" />{/if}
    {/if}
  </svg>
{/snippet}

{#if clip}
  <button class={['dial', size, { playing }]} aria-label={playing ? `Stop${name && ` ${name}`}` : (label ?? `Play${name && ` ${name}`}`)} onclick={() => (onplay && !playing ? onplay() : player.toggle(clip))}>{@render face()}</button>
{:else}
  <span class={['dial blank', size]}>{@render face()}</span>
{/if}

<style>
  .dial { flex: none; display: block; width: var(--dial, 76px); aspect-ratio: 1; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--ink); }
  .large { width: var(--dial, 100%); }
  svg { display: block; width: 100%; height: 100%; }
  .marks { stroke: currentColor; stroke-width: 0.75; }
  .small .marks { stroke-width: 1.7; }
  .disc { fill: currentColor; transition: fill 0.12s; }
  .hub { fill: var(--play); }
  .sign { fill: var(--ink); }
  /* At this size the whole disc is the sign. */
  .small .hub { fill: none; }
  .small .sign { fill: var(--paper); transform: scale(1.7); transform-origin: 50px 50px; }
  .small.playing .disc { fill: var(--play); }
  .small.playing .sign { fill: var(--ink); }
  .hand path { stroke: var(--play); stroke-width: 1.5; }
  .small .hand path { stroke-width: 3.4; }
  .blank .marks { stroke: var(--hair); }
  .blank .disc { fill: none; stroke: var(--hair); stroke-width: 0.8; }
  .small.blank .disc { stroke-width: 1.8; }
  @media (hover: hover) { button:hover .disc { fill: var(--ink-lift); } .small.playing:hover .disc { fill: var(--play); } }
  /* The square already says it's playing. */
  @media (prefers-reduced-motion: reduce) { .hand { display: none; } }
</style>
