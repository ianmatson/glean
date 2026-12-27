<script lang="ts">
  import Actions from './Actions.svelte';
  import { arrive } from './arrive';

  let { app }: { app: string } = $props();
</script>

<!-- Two glasses again: one for each of you. -->
<section aria-labelledby="begin" {@attach arrive(0.4)}>
  <img class="speaker" src="/table/speaker.webp" srcset="/table/speaker.webp 800w, /table/speaker-1200.webp 1200w" sizes="(min-width: 900px) 50vw, 66vw" width="800" height="800" alt="" loading="lazy" decoding="async" />
  <img class="learner" src="/table/learner.webp" srcset="/table/learner.webp 800w, /table/learner-1200.webp 1200w" sizes="(min-width: 900px) 50vw, 66vw" width="800" height="800" alt="" loading="lazy" decoding="async" />
  <div class="text">
    <h2 id="begin">Who will you learn from?</h2>
    <p class="lead"><span>A grandparent, a neighbor, a friend.</span> <span>Two pictures are enough for a first lesson.</span></p>
    <Actions {app} />
  </div>
</section>

<style>
  section {
    position: relative;
    display: grid;
    place-items: center;
    overflow: hidden;
    padding: calc(var(--space) + 40vw) var(--edge);
    background: var(--sunken);
    text-align: center;
  }
  .text { position: relative; display: grid; justify-items: center; gap: 18px; }
  .lead span { display: block; text-wrap: balance; }
  .text :global(.actions) { justify-content: center; margin-top: 14px; }
  .text :global(.pill:not(.first)) { background: rgb(28 26 24 / 0.09); }

  img { position: absolute; width: var(--saucer); height: auto; transition: translate 900ms cubic-bezier(0.22, 1, 0.36, 1); }
  section { --saucer: 66vw; }
  .speaker { top: -10vw; left: -20vw; }
  .learner { right: -24vw; bottom: -14vw; }
  section:global(.waiting) .speaker { translate: -8% 0; }
  section:global(.waiting) .learner { translate: 8% 0; }

  @media (min-width: 900px) {
    section { --saucer: clamp(440px, 50vw, 960px); min-height: min(900px, 92svh); padding-block: var(--space); }
    .speaker { top: 50%; left: calc(var(--saucer) * -0.4); margin-top: calc(var(--saucer) * -0.5); }
    .learner { top: 50%; right: calc(var(--saucer) * -0.46); bottom: auto; margin-top: calc(var(--saucer) * -0.5); }
    h2 { max-width: 8em; font-size: clamp(56px, 6.4vw, 96px); }
  }
</style>
