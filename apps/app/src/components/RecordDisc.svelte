<script lang="ts">
  import { clock } from '../lib/files';
  import { recorder, type Target } from '../lib/recorder.svelte';
  import Disc from './Disc.svelte';
  import Glyph from './Glyph.svelte';

  /** The microphone. A halo follows the voice, so it's clear something is being heard. */
  let { target, onkeep, label = 'Record', small = false, timer = true, prepare }: {
    target: Target; onkeep?: (id: string) => void; label?: string; small?: boolean;
    /** Off where the time is already shown large. */
    timer?: boolean;
    /** Makes sure there is something to record onto, and says what. */
    prepare?: () => Promise<Target | undefined>;
  } = $props();
  const on = $derived(recorder.phase === 'recording' || recorder.phase === 'paused');

  export async function press() {
    if (on) {
      const id = await recorder.stop();
      if (id) onkeep?.(id);
    } else if (!recorder.busy) {
      const to = prepare ? await prepare() : target;
      if (to) await recorder.start(to);
    }
  }
</script>

<span class={['mic', { on, small }]} style:--level={recorder.level}>
  <span class="halo"></span>
  <Disc tone="red" {small} label={on ? 'Stop and keep' : label} disabled={recorder.phase === 'asking' || recorder.phase === 'saving' || !recorder.supported} onclick={press}>
    <Glyph name={on ? 'stop' : 'mic'} size={on && timer ? 24 : small ? 26 : 34} />
    {#if on && timer}<span class="time nums" aria-hidden="true">{clock(recorder.seconds)}</span>{/if}
  </Disc>
  {#if on && timer}<span class="hidden" role="timer" aria-label="Recording, {clock(recorder.seconds)}">{clock(recorder.seconds)}</span>{/if}
</span>

<style>
  .mic { position: relative; display: grid; place-items: center; }
  .halo { position: absolute; inset: 0; border-radius: 50%; background: var(--red); opacity: 0; transition: opacity 0.2s; }
  .on .halo { opacity: 0.22; scale: calc(1.06 + var(--level) * 0.62); transition: scale 0.09s linear, opacity 0.2s; }
  .time { font-size: 0.875rem; font-weight: 600; line-height: 1.1; }
  @media (prefers-reduced-motion: reduce) { .on .halo { scale: 1.16; } }
</style>
