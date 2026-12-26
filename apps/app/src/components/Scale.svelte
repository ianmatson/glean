<script lang="ts">
  /** A row of marks like a printed gauge: the first `done` stand tall, `at` is where the slider sits. */
  let { total, done = 0, at }: { total: number; done?: number; at?: number } = $props();
</script>

<span class="scale" aria-hidden="true">{#each { length: Math.min(total, 60) } as _, i (i)}<i class={{ done: i < done, at: i === at }}></i>{/each}</span>

<style>
  .scale { display: inline-flex; align-items: flex-end; gap: clamp(2px, 0.7cqi, 7px); height: 22px; }
  i { width: 4px; height: 9px; border-radius: 2px; background: var(--ink); }
  .done { height: 22px; }
  .at { width: 9px; height: 22px; border-radius: 1px; background: var(--play); }
</style>
