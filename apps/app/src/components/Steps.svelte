<script lang="ts">
  export type Mark = '' | 'done' | 'right' | 'missed';
  /** Where someone is in a set. Up to thirty get a mark each; more become one line. */
  let { at, of, marks = [], label }: { at: number; of: number; marks?: Mark[]; label?: string } = $props();
  const MOST = 30;
</script>

<div class="steps" role="img" aria-label={label ?? `${Math.min(at + 1, of)} of ${of}`}>
  {#if of <= MOST}{#each { length: of } as _, i (i)}<span class={[marks[i] ?? '', { now: i === at }]}></span>{/each}
  {:else}<span class="track"><span class="fill" style:width="{((at + 1) / of) * 100}%"></span></span>{/if}
</div>

<style>
  .steps { display: flex; gap: clamp(3px, 0.6vw, 6px); align-items: center; width: min(100%, 460px); max-width: 100%; height: 20px; margin-inline: auto; }
  .steps > span { flex: 1; height: 5px; border-radius: 3px; background: rgb(28 26 24 / 0.14); transition: background-color 0.28s ease-out, flex-grow 0.42s var(--settle); }
  .steps > .done { background: rgb(28 26 24 / 0.5); }
  .steps > .right { background: var(--teal); }
  .steps > .missed { background: rgb(28 26 24 / 0.5); }
  .steps > .now { flex-grow: 2.4; background: var(--ink); }
  .steps > .track { overflow: hidden; }
  .fill { display: block; height: 100%; border-radius: inherit; background: var(--ink); transition: width 0.42s var(--settle); }
  @media (forced-colors: active) { .steps { forced-color-adjust: none; } .steps > span { background: GrayText; } .steps > :is(.done, .right, .missed) { background: CanvasText; } .steps > .now, .steps .fill { background: Highlight; } }
</style>
