<script lang="ts">
  import { X } from '@lucide/svelte';
  import { onMount, untrack, type Snippet } from 'svelte';
  import { keyboard } from '../lib/keyboard.svelte';
  import { notice } from '../lib/notice.svelte';
  import Messages from './Messages.svelte';

  /** Something to deal with before going on. Its contents can close it. */
  let { title, wide = false, onclose, children, foot, head }: { title: string; wide?: boolean; onclose: () => void; children: Snippet<[() => void]>; foot?: Snippet<[() => void]>; head?: Snippet } = $props();
  let dialog = $state<HTMLDialogElement>();
  let heading = $state<HTMLElement>();
  let leaving = $state(false);
  const id = $props.id();

  onMount(() => {
    dialog!.showModal();
    // Starts at what there is to write, or else at the title, not at whichever button comes first.
    (dialog!.querySelector<HTMLElement>('[autofocus]') ?? heading)?.focus({ preventScroll: true });
  });
  $effect(() => {
    if (leaving) return;
    untrack(() => notice.sheets++);
    return () => notice.sheets--;
  });

  // It gets shorter to make room for a keyboard, which can hide the field that's being filled in.
  $effect(() => keyboard.moved(() => {
    const field = document.activeElement;
    if (field?.matches('input, textarea') && dialog?.contains(field)) field.scrollIntoView({ block: 'nearest' });
  }));

  const close = () => dialog?.close();
  /** It leaves the way it came in, and is only gone after that. */
  async function closed() {
    leaving = true;
    if (!dialog) return; // the screen under it went first
    await Promise.allSettled(dialog.getAnimations().map((animation) => animation.finished));
    onclose();
  }
  // Only a press that starts and ends outside counts, so selecting text and
  // letting go over the edge doesn't close it.
  let outside = false;
  const beyond = (event: MouseEvent) => event.target === dialog;
</script>

<dialog
  bind:this={dialog} class={{ wide }} aria-labelledby="{id}-title" onclose={closed}
  onpointerdown={(event) => (outside = beyond(event))} onclick={(event) => outside && beyond(event) && close()}
>
  <div class="sheet">
    <header>
      <h2 bind:this={heading} id="{id}-title" tabindex="-1">{title}</h2>
      {@render head?.()}
      <button class="round small filled close" aria-label="Close" onclick={close}><X /></button>
    </header>
    <div class="body">{@render children(close)}</div>
    {#if foot}<footer>{@render foot(close)}</footer>{/if}
  </div>
  {#if !leaving}<Messages />{/if}
</dialog>

<style>
  dialog {
    --around: max(20px, env(safe-area-inset-top), env(safe-area-inset-bottom));
    width: min(560px, calc(100vw - 2 * max(20px, var(--notch)))); max-width: none; max-height: min(860px, calc(100dvh - 2 * var(--around) - var(--keyboard, 0px))); bottom: var(--keyboard, 0px); margin: auto; padding: 0; border: 0; border-radius: 28px;
    background: var(--raised); color: var(--ink); font: 400 1.0625rem/1.5 var(--ui); letter-spacing: 0; overflow: hidden; box-shadow: 0 32px 80px -24px rgb(28 26 24 / 0.5);
  }
  dialog.wide { width: min(880px, calc(100vw - 2 * max(20px, var(--notch)))); }
  dialog[open] { display: grid; opacity: 1; transform: none; transition: opacity 0.2s ease-out, transform 0.42s var(--settle), overlay 0.2s allow-discrete, display 0.2s allow-discrete; }
  dialog { opacity: 0; transform: translateY(20px) scale(0.985); transition: opacity 0.16s ease-in, transform 0.2s ease-in, overlay 0.2s allow-discrete, display 0.2s allow-discrete; }
  dialog:not([open]) { pointer-events: none; }
  dialog::backdrop { background: rgb(28 26 24 / 0); transition: background-color 0.2s ease-out, overlay 0.2s allow-discrete, display 0.2s allow-discrete; }
  dialog[open]::backdrop { background: rgb(28 26 24 / 0.42); }
  @starting-style {
    dialog[open] { opacity: 0; transform: translateY(32px) scale(0.985); }
    dialog[open]::backdrop { background: rgb(28 26 24 / 0); }
  }
  .sheet { display: flex; flex-direction: column; max-height: inherit; min-height: 0; }
  header { display: flex; align-items: center; gap: 12px; padding: 20px 20px 12px 28px; }
  h2 { flex: 1; font-size: 1.375rem; letter-spacing: -0.022em; }
  .body { flex: 1; min-height: 0; padding: 4px 28px 28px; overflow-y: auto; overscroll-behavior: contain; }
  .body :global(:is(input, textarea)) { scroll-margin-block: 44px 16px; }
  footer { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 10px; padding: 16px 28px calc(24px + env(safe-area-inset-bottom)); }
  .sheet:has(footer) .body { padding-bottom: 8px; }
  @media (max-width: 640px) {
    dialog, dialog.wide { width: 100vw; margin: auto 0 0; max-height: calc(100dvh - max(24px, env(safe-area-inset-top) + 8px) - var(--keyboard, 0px)); border-radius: 28px 28px 0 0; }
    dialog { opacity: 1; transform: translateY(100%); transition: transform 0.24s cubic-bezier(0.4, 0, 1, 0.9), overlay 0.24s allow-discrete, display 0.24s allow-discrete; }
    dialog::backdrop { transition-duration: 0.24s; }
    @starting-style { dialog[open] { opacity: 1; transform: translateY(100%); } }
    header { padding: 18px 16px 10px 22px; }
    .body { padding: 4px 22px calc(26px + env(safe-area-inset-bottom)); }
    footer { padding-inline: 22px; justify-content: stretch; }
    /* Side by side in equal parts, or one above the other once larger text needs the room. */
    footer :global(.btn) { flex: 1; min-width: fit-content; white-space: normal; }
  }
</style>
