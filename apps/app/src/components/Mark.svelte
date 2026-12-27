<script lang="ts">
  let { size = 28, drop = false }: { size?: number | string; drop?: boolean } = $props();
</script>

<svg class={{ drop }} viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
  <path d="M50.2 5H58.9V29.9A30.3 30.3 0 0 1 5.4 49.4L12 43.8A21.6 21.6 0 0 0 50.2 29.9Z" />
  <circle cx="28.6" cy="23.4" r="18.4" />
</svg>

<style>
  svg { overflow: visible; }
  path { fill: var(--ink); }
  circle { fill: var(--gold); }
  @media (forced-colors: active) { path { fill: CanvasText; } }
  /* The disc falls into the hook, once. */
  .drop circle { animation: fall 0.95s 0.3s backwards; }
  .drop path { animation: appear 0.5s ease-out backwards; }
  @keyframes fall {
    0% { transform: translateY(-46px); opacity: 0; animation-timing-function: cubic-bezier(0.5, 0, 0.9, 0.6); }
    18% { opacity: 1; }
    58% { transform: translateY(1.7px); animation-timing-function: cubic-bezier(0.2, 0.7, 0.4, 1); }
    76% { transform: translateY(-1.5px); animation-timing-function: cubic-bezier(0.4, 0, 0.5, 1); }
    100% { transform: none; }
  }
</style>
