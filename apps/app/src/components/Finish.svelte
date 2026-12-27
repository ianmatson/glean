<script lang="ts">
  import type { Snippet } from 'svelte';
  import Mark from './Mark.svelte';

  /** How something ends: what came of it, then what to do next. */
  let { title, children, actions }: { title: string; children?: Snippet; actions: Snippet } = $props();
</script>

<section>
  <div class="mark"><Mark size={72} drop /></div>
  <h2 aria-live="polite">{title}</h2>
  {#if children}<div class="more">{@render children()}</div>{/if}
  <div class="actions">{@render actions()}</div>
</section>

<style>
  section { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: safe center; gap: 18px; min-height: 0; padding-block: 12px 20px; text-align: center; }
  section > :not(.more) { flex: none; }
  h2 { max-width: 18ch; font-size: clamp(1.875rem, 1.4rem + 2vw, 2.75rem); line-height: 1.06; letter-spacing: -0.034em; }
  /* What to do next stays in reach, however long this gets. */
  .more { width: min(100%, 560px); text-wrap: balance; color: var(--ink-2); overflow-y: auto; }
  .actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; padding-top: 10px; }
</style>
