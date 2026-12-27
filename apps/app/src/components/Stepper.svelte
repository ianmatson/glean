<script lang="ts">
  import { Minus, Plus } from '@lucide/svelte';
  let { value, min, max, step = 1, label, show = String, onchange }: { value: number; min: number; max: number; step?: number; label: string; show?: (value: number) => string; onchange: (value: number) => void } = $props();
  const change = (by: number) => onchange(Math.min(max, Math.max(min, Math.round((value + by) * 100) / 100)));
</script>

<div role="group" aria-label={label}>
  <span class="name">{label}</span>
  <button class="round small filled" aria-label="Less" disabled={value <= min} onclick={() => change(-step)}><Minus /></button>
  <output class="nums" aria-live="polite">{show(value)}</output>
  <button class="round small filled" aria-label="More" disabled={value >= max} onclick={() => change(step)}><Plus /></button>
</div>

<style>
  div { display: flex; align-items: center; gap: 4px; min-height: 52px; font-weight: 500; }
  .name { flex: 1; line-height: 1.3; }
  output { min-width: 4.4em; text-align: center; font-weight: 550; }
</style>
