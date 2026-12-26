<script lang="ts">
  let { level }: { level: 'words' | 'routines' | 'stories' } = $props();
</script>

<!-- Loose, in a row, joined up. -->
<svg viewBox="0 0 320 220" aria-hidden="true">
  {#if level === 'words'}<circle cx="52" cy="60" r="44" /><circle class="accent" cx="176" cy="140" r="64" /><circle cx="276" cy="50" r="30" />
  {:else if level === 'routines'}<circle cx="44" cy="110" r="44" /><circle cx="160" cy="110" r="44" /><circle cx="276" cy="110" r="44" /><path class="fine" d="M44 178v18M160 178v18M276 178v18" />
  {:else}<path d="M20 110h280" /><circle cx="44" cy="110" r="44" /><circle cx="160" cy="110" r="44" /><circle cx="276" cy="110" r="44" /><path class="hand" d="M160 30v160" />{/if}
</svg>

<style>
  svg { display: block; width: 100%; max-width: 340px; height: auto; fill: var(--ink); }
  path { stroke: var(--ink); stroke-width: 14; }
  .fine { stroke-width: 6; }
  .hand { stroke: var(--play); stroke-width: 8; }
  .accent { fill: var(--right); }
</style>
