<script lang="ts">
  import { CirclePause, Cloud, CloudCheck, CloudExclamationPoint, CloudOff, CloudSync, WifiOff } from '@lucide/svelte';
  import { SAYS, standing, type Standing } from '../lib/standing';

  /** Whether this device has what the others have, and the way to change that. It only says “Synced” when it is. */
  const GLYPHS: Record<Standing, typeof Cloud> = {
    off: CloudOff, paused: CirclePause, pending: Cloud, syncing: CloudSync, synced: CloudCheck, offline: WifiOff,
    error: CloudExclamationPoint, full: CloudExclamationPoint, deviceFull: CloudExclamationPoint, signin: CloudExclamationPoint,
  };
  const now = $derived(standing());
  const Icon = $derived(GLYPHS[now]);
</script>

<a class={{ heed: Icon === CloudExclamationPoint }} href="#/settings" data-sync={now}><Icon /><span>{SAYS[now].short}</span><span class="hidden">. Sync settings</span></a>

<style>
  /* Only ink. Every color here already means something else. */
  a { view-transition-name: sync; display: flex; align-items: center; gap: 7px; flex: none; min-width: 44px; min-height: 44px; color: var(--ink-2); font-size: 0.9375rem; font-weight: 500; line-height: 1.2; letter-spacing: -0.005em; white-space: nowrap; text-decoration: none; border-radius: 14px; transition: color 0.14s ease-out; }
  a > :global(svg) { width: 19px; height: 19px; }
  .heed { color: var(--ink); }
  @media (hover: hover) { a:hover { color: var(--ink); } }
  @media (max-width: 699px) { a { margin-left: auto; } }
  /* Where the words don't fit, however large someone has set their text, there's the glyph. They're still read out. */
  @media (max-width: 21.9em), (min-width: 700px) and (max-width: 50em) {
    a { justify-content: center; }
    a > span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  }
</style>
