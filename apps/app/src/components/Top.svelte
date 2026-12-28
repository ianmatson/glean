<script lang="ts">
  import { Plus, Settings2 } from '@lucide/svelte';
  import { library } from '../lib/library.svelte';
  import { router } from '../lib/route.svelte';
  import Glyph from './Glyph.svelte';
  import SyncStatus from './SyncStatus.svelte';
  import Wordmark from './Wordmark.svelte';

  /** `bare` before there's a language to have lessons in, or while there's one thing to finish. */
  let { bare = false }: { bare?: boolean } = $props();
  const at = $derived(router.route.name);
</script>

<header class="wrap">
  <a class="mark" href="#/" aria-label="Glean, your lessons"><Wordmark width={92} /></a>
  {#if bare}<a class="btn small" href={at === 'connections' || (at === 'import' && library.languages.length) ? '#/settings' : '#/'}>Back</a>{:else}
  {#if at !== 'settings'}<SyncStatus />{/if}
  <nav class="tabs" aria-label="Main">
    <a href="#/" aria-current={at === 'home' ? 'page' : undefined}><Glyph name="table" size={22} /><span>Lessons</span></a>
    <a href="#/library" aria-current={at === 'library' ? 'page' : undefined}><Glyph name="review" size={22} /><span>Library</span></a>
    <a class="new" href="#/new" aria-current={at === 'new' ? 'page' : undefined}><Plus size={22} /><span>New lesson</span></a>
  </nav>
  <a class="round" href="#/settings" aria-label="Settings" aria-current={at === 'settings' ? 'page' : undefined}><Settings2 /></a>
  {/if}
</header>

<style>
  header { display: flex; align-items: center; justify-content: space-between; gap: 28px; padding-top: calc(18px + env(safe-area-inset-top)); padding-bottom: 10px; }
  .mark { display: block; margin: 0 -10px -6px; padding: 6px 10px; border-radius: 14px; }
  /* What's on the next screen as well stays put while the rest changes. */
  nav { display: flex; gap: 4px; flex: 1; justify-content: flex-end; view-transition-name: tabs; }
  .round { view-transition-name: settings; }
  nav a { display: inline-flex; align-items: center; gap: 9px; min-height: 44px; padding: 0 18px; border-radius: 22px; font-weight: 550; text-decoration: none; color: var(--ink-2); transition: background-color 0.14s ease-out, color 0.14s ease-out; }
  nav a :global(svg) { display: none; }
  nav .new :global(svg) { display: block; }
  nav [aria-current] { color: var(--ink); background: var(--sunken); }
  .new { order: 3; margin-left: 8px; background: var(--ink); color: var(--paper); padding-left: 14px; }
  .new[aria-current] { display: none; }
  /* The glyph lines up with what's below it, not its empty margin. */
  .round:not([aria-current]) { margin-right: -14px; }
  .round[aria-current] { background: var(--sunken); }
  @media (hover: hover) { nav a:hover { color: var(--ink); } nav .new:hover { color: var(--paper); background: var(--ink-hover); } }

  /* Within reach of a thumb. */
  @media (max-width: 699px) {
    header { gap: 8px; padding-block: calc(12px + env(safe-area-inset-top)) 4px; }
    nav { position: fixed; z-index: 6; inset: auto auto calc(max(14px, env(safe-area-inset-bottom))) 50%; translate: -50%; flex: none; gap: 4px; padding: 7px; border-radius: 35px; background: var(--raised); box-shadow: var(--lift); }
    nav a { flex-direction: column; justify-content: center; gap: 2px; width: 88px; height: 56px; padding: 0; border-radius: 28px; font-size: min(0.8125rem, 20px); line-height: 1.2; }
    nav a :global(svg) { display: block; }
    nav .new { width: 56px; margin: 0; padding: 0; }
    .new span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    .new[aria-current] { display: inline-flex; background: var(--sunken); color: var(--ink); }
    header:has(nav)::after { content: ''; position: fixed; z-index: 5; inset: auto 0 0; height: calc(76px + max(14px, env(safe-area-inset-bottom))); background: linear-gradient(to top, var(--paper) 24%, rgb(243 240 232 / 0)); pointer-events: none; }
  }
</style>
