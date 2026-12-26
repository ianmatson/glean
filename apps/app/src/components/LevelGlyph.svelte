<script lang="ts">
  import type { Level } from '../lib/types';
  let { level }: { level: Level } = $props();
</script>

<!-- Loose, in a row, joined up. -->
<svg viewBox="0 0 64 40" aria-hidden="true">
  {#if level === 'words'}<circle cx="11" cy="11" r="8" /><circle cx="34" cy="29" r="8" /><circle cx="54" cy="12" r="8" />
  {:else if level === 'routines'}<circle cx="10" cy="20" r="8" /><circle cx="32" cy="20" r="8" /><circle cx="54" cy="20" r="8" />
  {:else}<path d="M10 20h44" /><circle cx="10" cy="20" r="8" /><circle cx="32" cy="20" r="8" /><circle cx="54" cy="20" r="8" />{/if}
</svg>

<style>
  svg { display: block; width: 64px; height: 40px; fill: currentColor; }
  path { stroke: currentColor; stroke-width: 5; }
</style>
