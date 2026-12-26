<script lang="ts">
  import Plus from '@lucide/svelte/icons/plus';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import Dial from './Dial.svelte';
  import { secondsOf, WORDS, type Word } from './dial';
  import { player } from './player.svelte';

  let laid = $state(2);
  let word = $state.raw<Word>(WORDS[0]);
  const at = $derived(WORDS.indexOf(word));
  const coach = $derived(
    laid === 2 ? 'Start with two. Tap a picture to hear it.'
    : laid < 6 ? 'Easy now? Tap between them, then add another.'
    : 'Six words. In the app, a speaker says one and you point.',
  );

  function hear(next: Word) {
    word = next;
    void player.play(`hero-${next.id}`, next);
  }
  function restart() {
    player.stop();
    laid = 2;
    word = WORDS[0];
  }
</script>

<div class="instrument" role="group" aria-label="Try a lesson">
  <div class="dial"><Dial {word} place="hero" /></div>
  <div class="readout">
    <p class="word"><b lang="id">{word.word}</b>{word.means}</p>
    <p>Indonesian<br />{secondsOf(word).toFixed(2)} seconds</p>
    <p aria-live="polite">{player.failed ? 'That sound didn’t load. Try again.' : coach}</p>
  </div>
  <div class="scale" aria-hidden="true"><i style:--at={at}></i></div>
  <ul>
    {#each WORDS as entry, i (entry.id)}
      <li>
        {#if i < laid}<button class="picture" aria-label={entry.means} aria-pressed={entry === word} onclick={() => hear(entry)}><img src="/animals/{entry.id}.jpg" alt="" width="240" height="240" /></button>
        {:else if i === laid}<button class="add" onclick={() => (laid += 1)}><Plus size={26} strokeWidth={1.75} /><span class="hidden">Add a picture</span></button>
        {:else}<span class="slot"></span>{/if}
      </li>
    {/each}
  </ul>
  {#if laid === 6}<button class="btn again" onclick={restart}><RotateCcw />Start over</button>{/if}
</div>

<style>
  .instrument { display: grid; grid-template-columns: minmax(0, 1fr) 176px; gap: 0 clamp(16px, 2vw, 32px); align-content: start; position: relative; }
  .dial { width: min(100%, max(280px, 100svh - 372px)); justify-self: center; }
  .readout { align-self: center; display: grid; gap: 14px; font-size: 0.9375rem; line-height: 1.4; }
  .readout p { border-top: 1px solid var(--ink); padding-top: 8px; }
  .readout p:last-child { min-height: 5.2rem; }
  .word b { display: block; font-size: clamp(2rem, 1.4rem + 1.4vw, 2.75rem); font-weight: 500; line-height: 1.05; letter-spacing: -0.04em; }
  .scale { position: relative; grid-column: 1 / -1; height: 24px; margin-top: 14px; background: repeating-linear-gradient(90deg, var(--ink) 0 2px, transparent 2px 9px) bottom / 100% 13px no-repeat; }
  .scale i { position: absolute; bottom: 0; left: calc((var(--at) + 0.5) * 100% / 6 - 6px); width: 12px; height: 24px; background: var(--ink); box-shadow: 0 0 0 6px var(--paper); transition: left 0.25s cubic-bezier(0.3, 0, 0.1, 1); }
  ul { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: clamp(6px, 1vw, 14px); margin-top: 12px; }
  li button, .slot { display: grid; place-content: center; width: 100%; aspect-ratio: 1; padding: 0; border: 0; background: none; color: var(--ink); cursor: pointer; touch-action: manipulation; }
  .picture { position: relative; place-content: stretch; }
  img { width: 100%; aspect-ratio: 1; object-fit: cover; object-position: 50% 30%; }
  [aria-pressed='true']::after { content: ''; position: absolute; inset: 0; border: 5px solid var(--ink); box-shadow: inset 0 0 0 2px var(--paper); }
  .add { box-shadow: inset 0 0 0 1.5px var(--ink); }
  .slot { box-shadow: inset 0 0 0 1px var(--hair); cursor: default; }
  .again { position: absolute; top: 0; right: 0; }
  @media (hover: hover) { .add:hover { background: var(--shade); } }
  @media (max-width: 1100px) { .instrument { grid-template-columns: minmax(0, 1fr) 150px; } }
  @media (max-width: 560px) {
    .instrument { grid-template-columns: minmax(0, 1fr); }
    .dial { width: min(100%, 340px); }
    .readout { grid-template-columns: 1fr 1fr; gap: 10px 16px; width: 100%; }
    .readout p:last-child { grid-column: 1 / -1; min-height: 0; }
    .again { position: static; margin-top: 14px; }
  }
</style>
