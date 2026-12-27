<script lang="ts">
  import { prefs, RATES } from '../lib/prefs.svelte';
  import Menu from './Menu.svelte';

  /** Playback speed, the same everywhere. */
  const name = (rate: number) => (rate === 1 ? 'Normal' : `${rate}×`);
</script>

<Menu class="tool" align="start" aria-label="Speed, {name(prefs.current.rate)}">
  {#snippet trigger()}<span class="nums">{prefs.current.rate}×</span>Speed{/snippet}
  {#snippet children(close)}
    {#each RATES.toReversed() as rate (rate)}<button role="menuitemradio" aria-checked={rate === prefs.current.rate} onclick={() => { prefs.set({ rate }); close(); }}><span>{name(rate)}</span></button>{/each}
  {/snippet}
</Menu>
