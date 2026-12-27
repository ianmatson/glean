<script lang="ts">
  import { SPOKEN } from './pictures';

  // Hearing a word writes it.
  let { word, heard }: { word: string; heard: boolean } = $props();
</script>

<span class={['word', { heard }]} lang={SPOKEN} aria-hidden={!heard}>{word}</span>

<style>
  .word {
    position: relative;
    z-index: 0;
    display: inline-block;
    font-family: var(--spoken);
    font-weight: 400;
    letter-spacing: -0.01em;
    line-height: 1.05;
    white-space: nowrap;
  }
  .word:not(.heard) { visibility: hidden; }
  .heard { animation: write var(--travel); }
  @keyframes write { from { clip-path: inset(-20% 100% -30% -10%); } to { clip-path: inset(-20% -10% -30% -10%); } }
</style>
