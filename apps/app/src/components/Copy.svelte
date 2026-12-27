<script lang="ts">
  import { Check, Copy } from '@lucide/svelte';
  import { onDestroy } from 'svelte';

  /** Text to take somewhere else. Where copying isn't allowed, it's selected instead. */
  let { text, label, prose = false }: { text: string; label: string; prose?: boolean } = $props();
  let shown = $state<HTMLElement>();
  let copied = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(timer));

  async function copy() {
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
      timer = setTimeout(() => (copied = false), 2400);
    } catch {
      getSelection()?.selectAllChildren(shown!);
    }
  }
</script>

<div class={{ prose }}>
  <p bind:this={shown}>{text}</p>
  <button class="btn small" onclick={copy}>{#if copied}<Check />Copied{:else}<Copy />{label}{/if}</button>
  <span class="hidden" role="status">{copied ? 'Copied' : ''}</span>
</div>

<style>
  div { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 10px 16px; padding: 8px 8px 8px 20px; border-radius: 28px; background: var(--paper); }
  p { flex: 1; padding-block: 6px; font-weight: 550; line-height: 1.4; overflow-wrap: anywhere; user-select: text; }
  .btn { flex: none; min-width: 8.6em; }
  .prose p { font-weight: 400; }
  @media (max-width: 560px) {
    div { flex-direction: column; align-items: stretch; padding: 12px 12px 12px; border-radius: 22px; }
    p { padding: 4px 8px 2px; }
    .btn { min-height: 44px; border-radius: 22px; }
  }
</style>
