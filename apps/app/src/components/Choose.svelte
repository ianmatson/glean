<script lang="ts" generics="T extends string | number">
  import type { Snippet } from 'svelte';

  /** A few choices side by side, one of them on. */
  let { value, options, label, onchange, on = 'paper', icon, fill = false }: { value: T; options: { value: T; label: string }[]; label: string; onchange: (value: T) => void; on?: 'paper' | 'raised'; icon?: Snippet<[T]>; fill?: boolean } = $props();
  const name = $props.id();
</script>

<fieldset class={[on, { fill }]}>
  <legend class="hidden">{label}</legend>
  {#each options as option (option.value)}
    <label class={{ chosen: option.value === value }}>
      <input type="radio" {name} value={option.value} checked={option.value === value} onchange={() => onchange(option.value)} />
      {@render icon?.(option.value)}<span>{option.label}</span>
    </label>
  {/each}
</fieldset>

<style>
  fieldset { display: inline-flex; max-width: 100%; padding: 4px; border-radius: 24px; background: var(--sunken); overflow-x: auto; scrollbar-width: none; }
  .fill { display: flex; }
  .fill label { flex: 1; }
  label { position: relative; display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 40px; min-width: 44px; padding: 0 16px; border-radius: 20px; font-size: min(0.9375rem, 4.6vw); font-weight: 550; white-space: nowrap; cursor: pointer; color: var(--ink-2); transition: background-color 0.2s ease-out, color 0.14s ease-out, box-shadow 0.2s ease-out; }
  .chosen { background: var(--raised); color: var(--ink); box-shadow: 0 1px 3px rgb(28 26 24 / 0.13); }
  input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
  label:has(:focus-visible) { outline: 3px solid var(--ink); outline-offset: -1px; }
  @media (hover: hover) { label:hover { color: var(--ink); } }
  @media (max-width: 350px) { label { padding-inline: 9px; font-size: min(0.875rem, 4.7vw); } }
</style>
