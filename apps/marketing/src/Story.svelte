<script lang="ts">
  import { tick } from 'svelte';
  import Picture from './Picture.svelte';
  import { PICTURES, SPOKEN, type PictureId } from './pictures';
  import { voice } from './voice.svelte';

  /** The words caught in the note, in the order they come up. */
  const CAUGHT = ['bread', 'bottle', 'sugar'] as const satisfies readonly PictureId[];
  type Caught = (typeof CAUGHT)[number];

  // One is kept already, so the page shows what keeping a word does before anyone tries it.
  let kept = $state.raw<readonly Caught[]>(['bread']);
  /** The word last pressed. It can be put back. */
  let last = $state<Caught | null>(null);

  let spread: HTMLElement;
  const words = {} as Record<Caught, HTMLElement>;
  const panels = {} as Record<Caught, HTMLElement>;

  const place = (id: Caught) => `story:${id}`;
  const label = (id: Caught) => panels[id].querySelector<HTMLElement>('.label')!;

  async function keep(id: Caught) {
    void voice.play(id, place(id));
    last = id;
    if (kept.includes(id)) return;
    kept = CAUGHT.filter((other) => other === id || kept.includes(other));
    await tick();
    // The pictures are still making room, so work out where this one will stand.
    const { left, width } = panels[id].parentElement!.getBoundingClientRect();
    const { top, height } = label(id).getBoundingClientRect();
    carry(id, words[id].getBoundingClientRect(), new DOMRect(left + (width / kept.length) * kept.indexOf(id) + label(id).offsetLeft, top, 0, height));
  }

  async function putBack(event: MouseEvent) {
    const id = last!;
    const from = label(id).getBoundingClientRect();
    const focused = document.activeElement === event.currentTarget;
    voice.stop();
    kept = kept.filter((other) => other !== id);
    last = null;
    await tick();
    carry(id, from, words[id].getBoundingClientRect());
    if (focused) words[id].closest('button')!.focus();
  }

  /** The word itself travels between the note and its picture. */
  function carry(id: Caught, from: DOMRect, to: DOMRect) {
    spread.querySelector(`.carried[data-word="${id}"]`)?.remove();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const word = words[id].cloneNode(true) as HTMLElement;
    word.classList.add('carried');
    word.dataset.word = id;
    word.setAttribute('aria-hidden', 'true');
    spread.append(word);
    const base = spread.getBoundingClientRect();
    const at = (box: DOMRect) => `translate(${box.left - base.left}px, ${box.top - base.top}px) scale(${box.height / word.offsetHeight})`;
    const timing = { duration: 700, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };
    word.animate({ transform: [at(from), at(to)] }, timing).onfinish = () => word.remove();
    label(id).animate({ opacity: [0, 0] }, timing); // it's the same word, so show it once
    // Kept, it takes the color of words on that picture as it gets there. Put back, it melts into the one in the note.
    const ink = getComputedStyle(word).color, there = getComputedStyle(label(id)).color;
    word.animate(kept.includes(id) ? { color: [ink, ink, there, there], offset: [0, 0.85, 0.96, 1] } : { opacity: [1, 1, 0], offset: [0, 0.96, 1] }, timing);
  }
</script>

{#snippet caught(id: Caught)}
  {const held = $derived(kept.includes(id))}
  <button type="button" class={['caught', { held, playing: voice.at === place(id) }]} onclick={() => keep(id)}>
    <span class="sr">{held ? 'Hear' : 'Keep'}</span>
    <span class="said" lang={SPOKEN} bind:this={words[id]}>{PICTURES[id].word}</span>
  </button>
{/snippet}

<section aria-labelledby="story">
  <div class="text">
    <h2 id="story">Then ask for a story.</h2>
    <p class="lead">Record it, and write down whatever you catch, in any mix of languages. Keep the words you want to learn, and give each one its own picture and recording.</p>
  </div>

  <!-- A page of notes beside the pictures that come out of it. -->
  <div class="spread" bind:this={spread}>
    <div class="page">
      <p class="about">Your notes might look like this.</p>
      <h3>Saturday mornings</h3>
      <p class="note">Every Saturday her father baked <span class="whole">{@render caught('bread')}.</span> She carried a loaf next door with an empty <span class="whole">{@render caught('bottle')},</span> and the neighbor filled it with milk. There was always a lump of {@render caught('sugar')} for the walk home.</p>
      <div class="next">
        <p role="status">{#if last}<span class="said" lang={SPOKEN}>{PICTURES[last].word}</span> is one of your words.{:else}Press a highlighted word to keep it.{/if}</p>
        {#if last}<button type="button" class="undo" onclick={putBack}>Put it back</button>{/if}
      </div>
    </div>
    <div class="strip" role="group" aria-label="Words you kept">
      {#each CAUGHT as id (id)}
        <div class={['panel', { away: !kept.includes(id) }]} bind:this={panels[id]}><Picture {id} place={place(id)} heard sizes="(min-width: 900px) min(50vw, 64vh), 62vw" onpress={() => voice.play(id, place(id))} /></div>
      {/each}
      {#if !kept.length}<p class="none">The words you keep go here.</p>{/if}
    </div>
  </div>
</section>

<style>
  .text {
    display: grid;
    gap: 20px;
    padding: var(--space) var(--edge) clamp(36px, 4.5vw, 64px);
  }

  .spread { position: relative; display: grid; overflow: hidden; }
  .page {
    display: grid;
    align-content: center;
    padding: clamp(32px, 8vw, 56px) var(--edge) 20px;
    background: var(--raised);
  }
  .about { color: var(--ink-2); font-size: clamp(15px, 1vw, 19px); }
  h3 { margin-top: 22px; font-size: clamp(20px, 1.7vw, 25px); }
  .note { max-width: 19em; margin-top: 10px; font-size: clamp(24px, 4.2vw, 34px); letter-spacing: -0.015em; line-height: 1.55; text-wrap: pretty; }

  .said { display: inline-block; font-family: var(--spoken); font-size: 1.1em; letter-spacing: -0.01em; line-height: 1.05; }
  .whole { white-space: nowrap; }
  /* Room for a finger, without moving the words around it. */
  .caught {
    position: relative;
    z-index: 0;
    min-height: 44px;
    margin: -8px -5px;
    padding: 0 5px;
    border-radius: 0.2em;
    white-space: nowrap;
  }
  /* A highlighter's stroke. It fills in while you hear the word, and goes once the word is yours. */
  .caught::before {
    content: '';
    position: absolute;
    inset: calc(50% - 0.6em) calc(5px - 0.07em) calc(50% - 0.68em);
    z-index: -1;
    border-radius: 0.18em;
    background: var(--gold);
    clip-path: inset(54% 0 8% round 0.12em);
    transition: clip-path var(--settle), opacity 200ms ease-out;
  }
  .caught:hover::before, .playing::before { clip-path: inset(0 round 0.18em); }
  .held:not(.playing)::before { opacity: 0; }
  .held .said { text-decoration: underline 0.06em; text-underline-offset: 0.16em; }
  @media (forced-colors: active) {
    .caught:not(.held) .said { forced-color-adjust: none; background: Highlight; color: HighlightText; }
    .caught::before { display: none; }
  }

  .next { display: flex; align-items: center; gap: 14px; min-height: 44px; margin-top: 14px; font-size: clamp(16px, 1.05vw, 20px); }
  .next p { color: var(--ink-2); }
  .next .said { color: var(--ink); font-size: 1.2em; }
  .undo { margin: 0 -10px; padding: 10px; border-radius: 8px; font-weight: 500; text-decoration: underline 1.5px; text-underline-offset: 4px; }

  .strip { position: relative; display: flex; height: min(62vw, 420px); background: var(--sunken); }
  .strip :global(.label) { top: clamp(14px, 1.9vw, 32px); left: clamp(14px, 1.9vw, 32px); font-size: clamp(26px, 4.4vw, 38px); }
  .strip :global(.disc) { bottom: clamp(14px, 1.9vw, 32px); left: clamp(14px, 1.9vw, 32px); width: clamp(44px, 4.6vw, 68px); }
  .none { position: absolute; inset: 0; display: grid; place-items: center; padding: 20px; color: var(--ink-2); font-size: 16px; text-align: center; }

  .spread :global(.carried) { position: absolute; top: 0; left: 0; z-index: 2; margin: 0; font-size: 40px; text-decoration: none; transform-origin: 0 0; pointer-events: none; }

  @media (min-width: 900px) {
    .text { grid-template-columns: 1fr minmax(0, 27em); align-items: last baseline; column-gap: 64px; }
    .spread { grid-template-columns: 1fr 1fr; min-height: clamp(440px, 64svh, 720px); }
    .page { padding: clamp(40px, 4.4vw, 72px) clamp(32px, 4.4vw, 72px) clamp(40px, 4.4vw, 72px) var(--edge); }
    .note { font-size: clamp(26px, 2.6vw, 42px); }
    .strip { height: auto; }
    .strip :global(.label) { font-size: clamp(32px, 3.4vw, 54px); }
  }
</style>
