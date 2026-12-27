<script lang="ts">
  import Disc from './Disc.svelte';
  import { photograph, PICTURES, SPOKEN, STEPS } from './pictures';
  import { voice } from './voice.svelte';

  const place = (step: number) => `step:${step}`;

  let running = $state(false);

  async function run() {
    if (running) return voice.stop();
    running = true;
    await voice.playInOrder(STEPS.map(({ word }) => word), place);
    running = false;
  }
</script>

<section aria-labelledby="routine">
  <div class="text">
    <h2 id="routine">“How do you make tea?”</h2>
    <div class="about">
      <p class="lead">Knowing the word for sugar is one thing. How do you say “add a little sugar”? Photograph each step and record someone talking you through it.</p>
      <div class="try">
        <button type="button" class="pill" onclick={run}>
          <svg viewBox="0 0 24 24" aria-hidden="true">{#if running}<rect x="6" y="6" width="12" height="12" rx="1.6" />{:else}<path d="M8.4 5.3a.9.9 0 0 1 1.37-.77l10 6.2a.9.9 0 0 1 0 1.54l-10 6.2a.9.9 0 0 1-1.37-.77z" />{/if}</svg>
          {running ? 'Stop' : 'Play the steps'}
        </button>
        <p>This example plays one word per step.</p>
      </div>
    </div>
  </div>

  <!-- Four photographs of one glass. Each runs on into a field of its own color. -->
  <ol class={['steps', { running }]}>
    {#each STEPS as { photo, action, word }, i (photo)}
      {const on = $derived(voice.at === place(i))}
      <li>
        <button type="button" class={['step', { playing: on }]} data-step={photo} aria-current={on ? 'step' : undefined} onclick={() => voice.play(word, place(i))}>
          <span class="photo">
            <img {...photograph(photo)} sizes="(min-width: 760px) 25vw, 50vw" alt="" loading="lazy" decoding="async" />
            <span class="number">{i + 1}</span>
            <Disc {on} />
          </span>
          <span class="action">{action}</span>
          <span class="word" lang={SPOKEN}>{PICTURES[word].word}</span>
        </button>
      </li>
    {/each}
  </ol>
</section>

<style>
  .text {
    display: grid;
    gap: 20px;
    padding: var(--space) var(--edge) clamp(36px, 4.5vw, 64px);
  }
  .try { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 18px; margin-top: 24px; }
  .try p { color: var(--ink-2); font-size: clamp(15px, 0.9vw, 18px); }
  .pill { gap: 6px; min-width: 10.4em; padding: 0 22px 0 16px; }
  .pill svg { width: 20px; fill: currentColor; }

  .steps {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .step {
    position: relative;
    display: grid;
    align-content: start;
    width: 100%;
    height: 100%;
    overflow: hidden;
    container-type: inline-size;
    padding-bottom: clamp(14px, 1.9vw, 30px);
    background: var(--field);
    color: var(--on-field);
    transition: color var(--settle);
  }
  .step > span:not(.photo) { position: relative; padding: 0 clamp(14px, 6cqw, 32px); }
  .photo { position: relative; }
  img {
    width: 100%;
    height: auto;
    mask: linear-gradient(#000 90%, transparent);
    transition: scale var(--travel);
  }
  .photo > :global(.disc) { position: absolute; bottom: 4cqw; left: clamp(14px, 6cqw, 32px); width: clamp(44px, 15cqw, 68px); }
  .number { position: absolute; top: clamp(12px, 5cqw, 28px); left: clamp(14px, 6cqw, 32px); font-size: clamp(18px, 6.6cqw, 32px); font-weight: 600; letter-spacing: -0.02em; line-height: 1; }
  .action { font-size: clamp(15px, 5cqw, 20px); font-weight: 500; line-height: 1.3; }
  .word { font: 400 clamp(26px, 11cqw, 52px)/1.2 var(--spoken); letter-spacing: -0.01em; }

  .step:active img { scale: 0.985; transition: scale var(--press); }
  @media (hover: hover) {
    .step:hover:not(:active) img { scale: 1.025; }
  }
  .step:focus-visible { outline-color: transparent; }
  .step:focus-visible::after {
    content: '';
    position: absolute;
    inset: 5px;
    border: 3px solid;
    border-radius: 10px;
  }

  /* While they play in order, the lights go down on the ones that aren't speaking.
     What is written on them turns light, to stay readable. */
  .step::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 1;
    background: var(--ink);
    opacity: 0;
    transition: opacity var(--settle);
  }
  .step > span:not(.photo), .number { z-index: 2; }
  .running .step:not(.playing) { color: var(--paper); }
  .running .step:not(.playing)::before { opacity: 0.5; }

  /* The paper in each photograph. */
  [data-step='step-pour'] { --field: #49a095; --on-field: var(--ink); }
  [data-step='step-lime'] { --field: #f5b532; --on-field: var(--ink); }
  [data-step='step-sugar'] { --field: #261f1c; --on-field: var(--paper); }
  [data-step='step-stir'] { --field: #d27e60; --on-field: var(--ink); }

  @media (min-width: 760px) { .steps { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
  @media (min-width: 900px) {
    .text { grid-template-columns: 1fr minmax(0, 27em); align-items: end; column-gap: 64px; }
  }
</style>
