<script lang="ts">
  import Disc from './Disc.svelte';
  import { photograph, PICTURES, SPOKEN } from './pictures';
  import { voice } from './voice.svelte';

  const EXAMPLE = 'guh-LAHSS';
  let note = $state(EXAMPLE);
  // A longer note is set smaller, so it can still be seen whole.
  const smaller = $derived(note.length > 10 ? `${10 / note.length}em` : undefined);
</script>

<section aria-labelledby="any" data-picture="glass">
  <div class="text">
    <h2 id="any">Any language, written or not.</h2>
    <p class="lead">Type the name its speakers use for it, and begin. If you can’t spell a word yet, write yourself a note about how it sounds. Add the spelling when someone shows you.</p>
  </div>

  <div class="poster">
    <img {...photograph('glass')} sizes="(min-width: 900px) min(50vw, 860px), 74vw" alt="" loading="lazy" decoding="async" />
    <div class="try">
      <button type="button" class="hear" onclick={() => voice.play('glass', 'note')}>
        <Disc on={voice.at === 'note'} />
        <span><span class="sr">Hear the word for glass.</span> Listen, then write what you hear.</span>
      </button>
      <label class="note">
        <span>Your note</span>
        <span class="line"><input
          bind:value={note}
          style:font-size={smaller}
          maxlength="24"
          autocomplete="off"
          autocapitalize="off"
          autocorrect="off"
          spellcheck="false"
          enterkeyhint="done"
          onclick={(event) => { if (note === EXAMPLE) event.currentTarget.select(); }}
          onblur={() => { if (!note.trim()) note = EXAMPLE; }}
          onkeydown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
        /></span>
      </label>
      <p class="spelling">
        <span>The spelling, once you have it</span>
        <span class="said" lang={SPOKEN}>{PICTURES.glass.word}</span>
      </p>
    </div>
  </div>
</section>

<style>
  section {
    position: relative;
    display: grid;
    overflow: hidden;
    background: var(--field);
  }
  .text { position: relative; z-index: 1; display: grid; align-content: center; gap: 24px; padding: var(--space) var(--edge) 0; }
  h2 { max-width: 8em; }
  .lead { max-width: 24em; }

  .poster { --size: 74vw; position: relative; padding: clamp(28px, 8vw, 56px) var(--edge) calc(var(--space) * 0.86); }
  /* The photograph's backdrop is the section's own color, so it has no edge. The
     rim of the glass, not its shadow, meets the page's right edge. */
  img {
    position: absolute;
    right: calc(var(--edge) - var(--size) * 0.312);
    bottom: -13vw;
    width: var(--size);
    max-width: none;
    height: auto;
    mask-image: radial-gradient(circle closest-side, #000 82%, transparent);
  }

  .try { --type: clamp(44px, 13vw, 76px); position: relative; display: grid; font-size: 15px; font-weight: 500; line-height: 1.35; }
  .hear { display: flex; align-items: center; justify-self: start; gap: 16px; border-radius: 99px; font-size: 17px; text-align: left; }
  .hear > span:last-child { max-width: 10em; padding-right: 8px; }
  .hear :global(.disc) { width: 64px; }
  .hear:active :global(.disc) { scale: 0.95; transition: scale var(--press); }

  .note { display: block; margin-top: 32px; cursor: text; }
  .line { display: flex; align-items: center; height: 1.36em; border-bottom: 2px solid; font-size: var(--type); transition: box-shadow var(--press); }
  input { width: 100%; min-width: 0; height: 100%; margin: 0; padding: 0; border: 0; border-radius: 0; background: none; color: inherit; font: 600 1em/1.2 var(--sans); letter-spacing: -0.035em; }
  input:focus { outline: none; }
  .line:focus-within { box-shadow: 0 4px 0 currentColor; }

  .spelling { display: grid; width: 58vw; margin-top: 26px; }
  .said { font: 400 calc(var(--type) * 1.12)/1.2 var(--spoken); letter-spacing: -0.01em; }

  @media (min-width: 600px) {
    .poster { --size: 62vw; }
    img { bottom: 0; }
    .try { width: 56vw; }
  }
  @media (min-width: 900px) {
    section { grid-template-columns: 46vw minmax(0, 1fr); min-height: min(860px, 92svh); }
    .text { padding: var(--space) 0 var(--space) var(--edge); }
    .lead { max-width: min(29em, 40vw - var(--edge) / 2); }
    .poster { --size: min(50vw, 860px); display: grid; align-content: center; padding: var(--space) 0 var(--space) 3vw; }
    img { top: 50%; bottom: auto; translate: 0 -50%; }
    .try { --type: clamp(44px, 4.6vw, 80px); width: clamp(220px, 23vw, 400px); }
    .hear :global(.disc) { width: clamp(64px, 5.6vw, 92px); }
    .note { margin-top: clamp(28px, 3vw, 48px); }
    .spelling { width: auto; }
  }
</style>
