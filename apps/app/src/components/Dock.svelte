<script lang="ts">
  import type { Snippet } from 'svelte';

  /** Controls within reach of a thumb: `.left`, the main disc, `.right`, and `.across` for a scrubber. */
  let { children, above }: { children: Snippet; above?: Snippet } = $props();

  // Whatever floats above the controls needs to know how tall they are.
  let height = $state(0);
  $effect(() => {
    document.documentElement.style.setProperty('--floor', `${height}px`);
    return () => document.documentElement.style.removeProperty('--floor');
  });
</script>

<div class="floor" bind:clientHeight={height}>
  {#if above}<div class="above">{@render above()}</div>{/if}
  <div class="dock" role="group" aria-label="Controls">{@render children()}</div>
</div>

<style>
  /* Tighter where there's little height to share. By `--short`, or it would change with a phone browser's bars and push the pictures about. */
  .floor { --air: clamp(0px, var(--short) - 560px, 6px); position: relative; z-index: 4; display: grid; justify-items: center; gap: 12px; padding: calc(6px + var(--air)) max(12px, env(safe-area-inset-right)) max(8px + var(--air), env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left)); animation: rise 0.56s 0.06s var(--settle) backwards; }
  .above { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px; width: 100%; }
  .dock { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 4px clamp(6px, 2.4vw, 22px); width: min(100%, 620px); padding: calc(4px + var(--air) * 5 / 6) 14px; border-radius: 47px; background: var(--raised); box-shadow: var(--lift); }
  .dock:not(:has(*)) { display: none; }
  .dock > :global(:is(.left, .right)) { display: flex; align-items: center; justify-content: space-evenly; }
  .dock > :global(.across) { grid-column: 1 / -1; display: flex; align-items: center; gap: 4px; padding: 2px 2px 0; }
  .dock:has(> :global(.across)) { border-radius: 36px; }
  @media (max-width: 480px) { .above > :global(.btn.small) { padding-inline: 13px; gap: 6px; } }
  @media (max-width: 370px) { .above { gap: 5px; } .above > :global(.btn.small) { padding-inline: 10px; } }
  @media (max-width: 350px) { .above :global(.lucide-chevron-down) { display: none; } .floor { padding-inline: 8px; } .dock { padding-inline: 8px; column-gap: 2px; } }
  @media (min-width: 900px) { .floor { padding-bottom: max(8px + var(--air) + clamp(0px, var(--short) - 700px, 10px), env(safe-area-inset-bottom)); } }
</style>
