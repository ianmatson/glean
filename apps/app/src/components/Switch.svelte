<script lang="ts">
  let { checked, label, hint = '', onchange }: { checked: boolean; label: string; hint?: string; onchange: (checked: boolean) => void } = $props();
</script>

<label>
  <span>{label}{#if hint}<small>{hint}</small>{/if}</span>
  <input type="checkbox" role="switch" {checked} onchange={(event) => onchange(event.currentTarget.checked)} />
</label>

<style>
  label { display: flex; align-items: center; justify-content: space-between; gap: 20px; min-height: 52px; font-weight: 500; line-height: 1.3; cursor: pointer; }
  small { display: block; margin-top: 2px; font-size: 0.9375rem; font-weight: 400; color: var(--ink-2); }
  input { flex: none; position: relative; width: 52px; height: 32px; margin: 0; border-radius: 16px; appearance: none; background: #c9c2b2; cursor: pointer; transition: background-color 0.2s ease-out; }
  input::before { content: ''; position: absolute; left: 4px; top: 4px; width: 24px; height: 24px; border-radius: 50%; background: var(--raised); box-shadow: 0 1px 3px rgb(28 26 24 / 0.25); transition: transform 0.34s var(--settle); }
  input:checked { background: var(--ink); }
  input:checked::before { transform: translateX(20px); }
  @media (forced-colors: active) { input { forced-color-adjust: none; background: Canvas; } input::before { background: CanvasText; } input:checked { background: Highlight; } input:checked::before { background: HighlightText; } }
</style>
