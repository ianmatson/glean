<script lang="ts">
  import type { Snippet } from 'svelte';

  /** Nothing to show yet, said plainly, with the way forward. */
  let { title, children, actions }: { title: string; children?: Snippet; actions?: Snippet } = $props();
</script>

<section>
  <h2>{title}</h2>
  {#if children}<p>{@render children()}</p>{/if}
  {#if actions}<div>{@render actions()}</div>{/if}
</section>

<style>
  section { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 32px 12px 48px; text-align: center; }
  h2 { max-width: 22ch; font-size: clamp(1.625rem, 1.4rem + 1vw, 2.125rem); line-height: 1.1; letter-spacing: -0.03em; }
  p { max-width: 42ch; color: var(--ink-2); text-wrap: balance; }
  div { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; padding-top: 10px; }
</style>
