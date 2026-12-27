<script lang="ts">
  import { X } from '@lucide/svelte';
  import { notice } from '../lib/notice.svelte';
  import { offline } from '../lib/offline.svelte';
  import { player } from '../lib/player.svelte';
  import { recorder } from '../lib/recorder.svelte';
</script>

<!-- What just happened, and a way to take it back. -->
<div class="messages" aria-live="polite">
  {#if notice.note}
    {#key notice.note.id}
      <div class="message" role="group" onpointerenter={() => notice.hold()} onpointerleave={() => notice.wait()} onfocusin={() => notice.hold()} onfocusout={() => notice.wait()}>
        <p>{notice.note.message}</p>
        {#if notice.note.undo}<button class="btn small" onclick={() => notice.undo()}>Undo</button>{/if}
        <button class="round small" aria-label="Dismiss" onclick={() => notice.clear()}><X /></button>
      </div>
    {/key}
  {/if}
  {#if player.error}<div class="message"><p>{player.error}</p><button class="round small" aria-label="Dismiss" onclick={() => (player.error = '')}><X /></button></div>{/if}
  {#if offline.updateWaiting && !recorder.busy && !notice.sheets}<div class="message"><p>A new version of Glean is ready.</p><button class="btn small" onclick={() => offline.update()}>Reload</button><button class="round small" aria-label="Later" onclick={() => (offline.updateWaiting = false)}><X /></button></div>{/if}
</div>

<style>
  .messages { position: fixed; z-index: 20; inset: auto 12px calc(max(var(--floor, 0px), 12px + env(safe-area-inset-bottom)) + 8px + var(--tools, 0px) + var(--keyboard, 0px)); display: grid; justify-items: center; gap: 8px; pointer-events: none; }
  .message { display: flex; align-items: center; gap: 8px; max-width: min(560px, 100%); min-height: 56px; padding: 8px 8px 8px 24px; border-radius: 28px; background: var(--ink); color: var(--paper); font-weight: 500; line-height: 1.35; box-shadow: 0 20px 48px -18px rgb(28 26 24 / 0.6); pointer-events: auto; animation: rise 0.42s var(--settle); }
  .message p { padding-block: 5px; overflow-wrap: anywhere; }
  .btn { background: var(--paper); color: var(--ink); }
  .round { color: inherit; }
  .message :focus-visible { outline-color: var(--gold); }
  @media (hover: hover) { .round:hover:not(:disabled) { background: var(--ink-hover); } .btn:hover:not(:disabled) { background: var(--sunken); } }
  :global(dialog) .messages { bottom: calc(20px + env(safe-area-inset-bottom) + var(--keyboard, 0px)); }
</style>
