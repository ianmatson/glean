<script lang="ts">
  import Picture from './Picture.svelte';
  import { PICTURES, type PictureId } from './pictures';
  import { answer, ask, NEW_ROUND, ROUND } from './round';
  import { voice } from './voice.svelte';

  // Four corners around the voice.
  const places: PictureId[] = ['glass', 'bread', 'bottle', 'spoon'];

  let round = $state.raw(NEW_ROUND);
  const done = $derived(round.found.length === ROUND.length);
  const last = $derived(round.found.at(-1));
  const says = $derived.by(() => {
    if (round.missed) return 'Not that one. Listen again.';
    if (round.asked) return voice.at === 'practice' ? 'Listen.' : 'Which one was it?';
    if (done) return 'You found all four. Press to go again.';
    if (last) return `Yes, the ${PICTURES[last].name}. Press for another.`;
    return 'Press the gold disc. Tap what you hear.';
  });

  async function listen() {
    const before = round;
    const next = (round = ask(round));
    await voice.play(next.asked, 'practice');
    // Nobody heard it, so nothing was asked.
    if (voice.failed && round === next) round = before;
  }

  function choose(id: PictureId) {
    const next = answer(round, id);
    // Missed: say it again. Found, or just curious: say what this one is.
    if (next.missed) void voice.play(next.asked!, 'practice');
    else void voice.play(id, `practice:${id}`);
    round = next;
  }
</script>

<section aria-labelledby="practice">
  <div class="text">
    <h2 id="practice">The lesson ends. Their voice stays.</h2>
    <p class="lead">With their permission, record each word as you go, or bring in recordings you already have. Later, Glean plays one and you find the picture.</p>
    <p class="lead">Or just listen, with a pause to say each word back. Bookmark anything that won’t stick.</p>
  </div>

  <div class="round" role="group" aria-label="Find what you hear">
    <div class="pictures">
      {#each places as id (id)}
        <div class={['frame', { found: round.found.includes(id), missed: round.missed === id }]}>
          <Picture {id} place="practice:{id}" heard={round.found.includes(id)} sizes="(min-width: 900px) 24vw, 46vw" action={round.asked ? 'Choose the' : undefined} onpress={() => choose(id)} />
          <svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="m6.5 12.5 3.6 3.6 7.4-8" /></svg>
        </div>
      {/each}
      <button type="button" class={['voice', { speaking: voice.at === 'practice' }]} onclick={listen}>
        <span class="sr">{round.asked ? 'Hear the word again' : 'Hear a word'}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.4 5.3a.9.9 0 0 1 1.37-.77l10 6.2a.9.9 0 0 1 0 1.54l-10 6.2a.9.9 0 0 1-1.37-.77z" /></svg>
      </button>
    </div>
    <!-- Busy while the voice is speaking, so a screen reader waits to read this out. -->
    <p class="says" aria-live="polite" aria-busy={!!voice.at?.startsWith('practice')}>{says}</p>
  </div>
</section>

<style>
  section {
    display: grid;
    gap: clamp(40px, 6vw, 72px);
    padding: var(--space) var(--edge);
    background: var(--ink);
    color: var(--paper);
  }
  .text { display: grid; align-content: center; gap: 20px; }
  .lead { max-width: 27em; color: rgb(243 240 232 / 0.76); }
  .lead + .lead { margin-top: -4px; }

  .round { display: grid; justify-items: center; gap: 24px; }
  .pictures {
    position: relative;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: clamp(8px, 1.1vw, 16px);
    width: 100%;
    max-width: 82svh;
    container-type: inline-size;
  }
  .frame { position: relative; container-type: size; aspect-ratio: 1; transition: opacity var(--settle); }
  .frame :global(.picture) { border-radius: clamp(12px, 5.5cqw, 18px); }
  .frame :global(.picture:focus-visible) { outline-color: var(--paper); outline-offset: 3px; }
  .frame :global(.disc) { display: none; }
  .missed { opacity: 0.3; }

  /* Words sit in the outer corners, clear of the disc. */
  .frame :global(.label) { inset: 6cqh auto auto 7cqw; font-size: clamp(20px, 13cqw, 40px); }
  .frame:nth-child(2) :global(.label) { inset: 6cqh 7cqw auto auto; }
  .frame:nth-child(3) :global(.label) { inset: auto auto 6cqh 7cqw; }
  .frame:nth-child(4) :global(.label) { inset: auto 7cqw 6cqh auto; }
  .frame:not(.found) :global(.label) { opacity: 0; }

  .tick {
    position: absolute;
    inset: 6cqh 7cqw auto auto;
    width: clamp(24px, 12cqw, 36px);
    padding: 2px;
    border-radius: 50%;
    background: var(--teal);
    forced-color-adjust: none;
    fill: none;
    stroke: var(--paper);
    stroke-width: 2.4;
    stroke-linecap: round;
    stroke-linejoin: round;
    scale: 0;
    pointer-events: none;
    transition: scale var(--settle);
  }
  .frame:nth-child(2) .tick { inset: 6cqh auto auto 7cqw; }
  .frame:nth-child(3) .tick { inset: auto 7cqw 6cqh auto; }
  .frame:nth-child(4) .tick { inset: auto auto 6cqh 7cqw; }
  .found .tick { scale: 1; transition: scale var(--land); }

  .voice {
    position: absolute;
    top: 50%;
    left: 50%;
    display: grid;
    place-items: center;
    width: clamp(92px, 26cqw, 168px);
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--gold);
    box-shadow: 0 0 0 clamp(8px, 1.8cqw, 12px) var(--ink);
    color: var(--ink);
    forced-color-adjust: none; /* the text calls it gold */
    translate: -50% -50%;
    transition: scale var(--settle);
  }
  .voice:focus-visible { outline: 4px solid var(--paper); outline-offset: -10px; }
  .voice svg { width: 40%; fill: currentColor; transition: opacity var(--press); }
  .voice:active { scale: 0.95; transition: scale var(--press); }
  .speaking { scale: 1.1; transition: scale var(--land); }
  .speaking svg { opacity: 0; }

  .says { min-height: 1.5em; text-wrap: balance; font-size: clamp(17px, 1.35vw, 20px); font-weight: 500; text-align: center; }

  @media (min-width: 900px) {
    section { grid-template-columns: minmax(0, 5fr) minmax(0, 6fr); align-items: center; }
    .round { justify-self: end; width: 100%; max-width: min(660px, 78svh); }
  }
</style>
