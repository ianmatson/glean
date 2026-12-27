<script lang="ts" generics="T extends string | number">
  import { ChevronDown } from '@lucide/svelte';
  import Menu from './Menu.svelte';

  /** One setting, shown as what it's set to. */
  let { value, options, label, onchange, class: name = 'btn small', on }: { value: T; options: { value: T; label: string }[]; label: string; onchange: (value: T) => void; class?: string; on?: boolean } = $props();
  const chosen = $derived(options.find((option) => option.value === value) ?? options[0]);
</script>

<Menu class="{name}{on ? ' picked' : ''}" align="start" aria-label="{label}: {chosen?.label ?? ''}">
  {#snippet trigger()}<span>{chosen?.label}</span><ChevronDown />{/snippet}
  {#snippet children(close)}
    {#each options as option (option.value)}
      <button role="menuitemradio" aria-checked={option.value === value} onclick={() => { onchange(option.value); close(); }}><span>{option.label}</span></button>
    {/each}
  {/snippet}
</Menu>

<style>
  :global(.btn.picked) { background: var(--ink); color: var(--paper); }
  @media (hover: hover) { :global(.btn.picked:hover:not(:disabled)) { background: var(--ink-hover); } }
</style>
