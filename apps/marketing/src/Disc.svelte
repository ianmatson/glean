<script lang="ts">
  let { on }: { on: boolean } = $props();
</script>

<!-- Ready to play, or gold while you hear it. Whoever places it gives it a width. -->
<span class={['disc', { on }]} aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8.4 5.3a.9.9 0 0 1 1.37-.77l10 6.2a.9.9 0 0 1 0 1.54l-10 6.2a.9.9 0 0 1-1.37-.77z" /></svg></span>

<style>
  :where(.disc) { position: relative; } /* can be moved by whoever places it */
  .disc {
    display: grid;
    flex: none;
    place-items: center;
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--raised);
    color: var(--ink);
    transition: scale var(--settle);
  }
  .disc::before {
    content: '';
    position: absolute;
    inset: 9%;
    border-radius: 50%;
    background: var(--gold);
    forced-color-adjust: none; /* the light stays gold in high contrast too */
    scale: 0;
    transition: scale var(--settle);
  }
  svg {
    position: relative;
    width: 44%;
    fill: currentColor;
    transition: opacity var(--press);
  }
  .on { scale: 1.14; transition: scale var(--land); }
  .on::before { scale: 1; transition: scale var(--land); }
  .on svg { opacity: 0; }
</style>
