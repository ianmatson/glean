<script lang="ts">
  import { LEVELS, recorder } from '../lib/recorder.svelte';
  import { ticks } from '../lib/voice';

  let { itemId }: { itemId: string } = $props();
  const mine = $derived(recorder.itemId === itemId);
  const recording = $derived(mine && recorder.phase === 'recording');
  const asking = $derived(mine && recorder.phase === 'asking');
  const rest = ticks(null, LEVELS, 31, 2, 18);
  // Speech sits well below full scale, so draw it a little taller than it is.
  const levels = $derived(ticks(Array.from({ length: LEVELS }, (_, i) => Math.min(1, (recorder.levels[i] ?? 0) * 1.5)), LEVELS, 31, 2, 18));
</script>

<button
  class={['record', { recording }]} disabled={recorder.phase === 'saving' || !recorder.supported}
  aria-label={recording ? 'Stop and keep' : asking ? 'Cancel' : 'Record'} onclick={() => (recording || asking ? recorder.stop() : recorder.start(itemId))}
>
  <svg viewBox="0 0 100 100" aria-hidden="true">
    <path class="marks" d={recording ? levels : rest} />
    {#if recording}<path class="head" d="M50 19V31" transform="rotate({(recorder.at / LEVELS) * 360} 50 50)" />{/if}
    <circle class="disc" cx="50" cy="50" r="26" />
    {#if recording}<path class="sign" d="M42.5 42.5h15v15h-15z" />
    {:else if asking}<path class="line" d="m43 43 14 14m0-14-14 14" />
    {:else}<rect class="sign" x="46.2" y="38" width="7.6" height="14.4" rx="3.8" /><path class="line thin" d="M42.4 48.4a7.6 7.6 0 0 0 15.2 0M50 56v4.4" />{/if}
  </svg>
</button>

<style>
  .record { flex: none; display: block; width: var(--dial, 176px); aspect-ratio: 1; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--ink); }
  .record:disabled { opacity: 0.4; }
  svg { display: block; width: 100%; height: 100%; }
  .marks { stroke: var(--ink); stroke-width: 0.8; }
  .recording .marks { stroke: var(--record); stroke-width: 1; }
  .head { stroke: var(--ink); stroke-width: 1.6; }
  .disc { fill: var(--record); transition: fill 0.12s; }
  .sign { fill: #fff; }
  .line { fill: none; stroke: #fff; stroke-width: 3; }
  .thin { stroke-width: 2; stroke-linecap: round; }
  @media (hover: hover) { .record:hover:not(:disabled) .disc { fill: var(--record-deep); } }
</style>
