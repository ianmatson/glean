<script lang="ts" module>
  import type { Activity } from '../lib/route.svelte';
  export type GlyphName = Activity | 'play' | 'pause' | 'stop' | 'next' | 'previous' | 'back' | 'forward' | 'mic' | 'again';
</script>

<script lang="ts">
  let { name, size = 24 }: { name: GlyphName; size?: number } = $props();
</script>

<!-- Solid shapes, drawn from the same discs and bars as the posters. -->
<svg viewBox="0 0 32 32" width={size} height={size} fill="currentColor" aria-hidden="true">
  {#if name === 'play'}<path d="M10.2 6.9v18.2a1.6 1.6 0 0 0 2.44 1.36l14.7-9.1a1.6 1.6 0 0 0 0-2.72l-14.7-9.1A1.6 1.6 0 0 0 10.2 6.9Z" />
  {:else if name === 'pause'}<rect x="7.6" y="5.4" width="6.2" height="21.2" rx="1.9" /><rect x="18.2" y="5.4" width="6.2" height="21.2" rx="1.9" />
  {:else if name === 'stop'}<rect x="7.4" y="7.4" width="17.2" height="17.2" rx="3" />
  {:else if name === 'next'}<path d="M6.4 7.6v16.8a1.4 1.4 0 0 0 2.16 1.18l12.9-8.4a1.4 1.4 0 0 0 0-2.36l-12.9-8.4A1.4 1.4 0 0 0 6.4 7.6Z" /><rect x="22.6" y="6.2" width="3.8" height="19.6" rx="1.6" />
  {:else if name === 'previous'}<path d="M25.6 7.6v16.8a1.4 1.4 0 0 1-2.16 1.18l-12.9-8.4a1.4 1.4 0 0 1 0-2.36l12.9-8.4a1.4 1.4 0 0 1 2.16 1.18Z" /><rect x="5.6" y="6.2" width="3.8" height="19.6" rx="1.6" />
  {:else if name === 'back' || name === 'forward'}
    <g transform={name === 'forward' ? 'matrix(-1 0 0 1 32 0)' : undefined}><path d="M9.3 7.7A11.4 11.4 0 1 1 4.7 15" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" /><path d="M10.9 2.6v8.2a.9.9 0 0 1-1.45.7L4.3 7.4a.9.9 0 0 1 0-1.4l5.15-4.1a.9.9 0 0 1 1.45.7Z" /></g>
    <text x="16" y="21" text-anchor="middle" font-size="11.5" font-weight="700" letter-spacing="0">3</text>
  {:else if name === 'again'}<path d="M9.3 7.7A11.4 11.4 0 1 1 4.7 15" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" /><path d="M10.9 2.6v8.2a.9.9 0 0 1-1.45.7L4.3 7.4a.9.9 0 0 1 0-1.4l5.15-4.1a.9.9 0 0 1 1.45.7Z" />
  {:else if name === 'mic'}<rect x="11.4" y="2.8" width="9.2" height="16.8" rx="4.6" /><path d="M6.6 15.2a9.4 9.4 0 0 0 18.8 0M16 24.8v4" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" />
  {:else if name === 'table'}<rect x="3.6" y="3.6" width="11.4" height="11.4" rx="2.8" /><rect x="17" y="3.6" width="11.4" height="11.4" rx="2.8" /><rect x="3.6" y="17" width="11.4" height="11.4" rx="2.8" /><circle cx="22.7" cy="22.7" r="5.7" />
  {:else if name === 'record'}<circle cx="16" cy="16" r="11.6" />
  {:else if name === 'check'}<path d="m6.6 17.2 6.5 6.4L25.6 9.4" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />
  {:else if name === 'practice'}<rect x="10.6" y="3.2" width="18" height="18" rx="4" opacity="0.42" /><path fill-rule="evenodd" d="M7.4 9.2h11.8a4 4 0 0 1 4 4V25a4 4 0 0 1-4 4H7.4a4 4 0 0 1-4-4V13.2a4 4 0 0 1 4-4Zm5.9 4.7a5.2 5.2 0 1 0 0 10.4 5.2 5.2 0 0 0 0-10.4Z" />
  {:else if name === 'review'}<path d="M3.4 9.3v13.4a1.3 1.3 0 0 0 1.98 1.11l10.9-6.7a1.3 1.3 0 0 0 0-2.22L5.38 8.19A1.3 1.3 0 0 0 3.4 9.3Z" /><rect x="19.4" y="7.6" width="9.4" height="3.6" rx="1.8" /><rect x="19.4" y="14.2" width="9.4" height="3.6" rx="1.8" /><rect x="19.4" y="20.8" width="5.6" height="3.6" rx="1.8" />
  {:else if name === 'quiz'}<g opacity="0.42"><circle cx="6.4" cy="10.4" r="3.7" /><circle cx="25.6" cy="10.4" r="3.7" /><circle cx="6.4" cy="21.9" r="3.7" /><circle cx="16" cy="21.9" r="3.7" /><circle cx="25.6" cy="21.9" r="3.7" /></g><circle cx="16" cy="10.4" r="5.4" />
  {:else if name === 'compare'}<circle cx="11.4" cy="16" r="8.4" /><path d="M20.6 7.6a8.4 8.4 0 1 1-4.6 15.43 10 10 0 0 0 0-14.06 8.37 8.37 0 0 1 4.6-1.37Z" opacity="0.42" />
  {:else if name === 'listen'}<path d="M6 19.6V16a10 10 0 0 1 20 0v3.6" fill="none" stroke="currentColor" stroke-width="3.1" /><rect x="3.6" y="16.6" width="7.4" height="11.2" rx="3.2" /><rect x="21" y="16.6" width="7.4" height="11.2" rx="3.2" />
  {/if}
</svg>

<style>
  text { font-family: var(--ui); }
</style>
