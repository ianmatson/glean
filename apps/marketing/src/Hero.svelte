<script lang="ts">
  import Actions from './Actions.svelte';
  import Picture from './Picture.svelte';
  import { voice } from './voice.svelte';

  let { app }: { app: string } = $props();
</script>

<section class="hero">
  <div class="words">
    <h1>How do you learn a language without a course?</h1>
    <p>Record a few words with someone who speaks it. Glean uses those recordings to quiz you later.</p>
    <Actions {app} />
    <p class="note"><span>Works offline after you sign in.</span></p>
  </div>

  <!-- The photograph is chosen to match: headline beside the table, or above it. By touch
       only the width decides, so a toolbar coming or going never swaps it. The styles below
       ask the same question. -->
  <div class="scene">
    <picture>
      <source media="(min-width: 640px) and (min-aspect-ratio: 1/1), (min-width: 640px) and (pointer: coarse)" srcset="/table/wide-1024.webp 1024w, /table/wide-1536.webp 1536w" sizes="100vw" width="1536" height="1024" />
      <img src="/table/tall-1024.webp" srcset="/table/tall-640.webp 640w, /table/tall-1024.webp 1024w" sizes="(min-width: 900px) 125vw, 100vw" width="1024" height="1536" alt="Two people share a tablet over tea. One points to the screen." fetchpriority="high" />
    </picture>
    <div class="screen">
      <div class="lesson" role="group" aria-label="Two pictures to hear">
        {#each ['lime', 'glass'] as const as id (id)}
          <div class="frame"><Picture {id} place="hero:{id}" heard={voice.heard.has(id)} sizes="(min-width: 640px) 18vw, 28vw" onpress={() => voice.play(id, `hero:${id}`)} /></div>
        {/each}
      </div>
    </div>
  </div>
</section>

<style>
  .hero {
    position: relative;
    container-type: size;
    height: max(min(290px + 92.25vw, 680px), var(--screen) - var(--header));
    overflow: hidden;
  }

  /* As wide as the space under the words allows: the glasses start 68% of its
     width above the bottom edge, and nothing may sit on them. */
  .words, .scene { --copy: calc(290px + 24cqw); --wide: clamp(100cqw, (100cqh - var(--copy)) / 0.6825, 125cqw); }

  .words {
    position: relative;
    z-index: 1;
    padding: clamp(24px, 4.6cqh, 72px) var(--edge) 0;
  }
  h1 { font-size: clamp(34px, min(10.3cqw, 6.6cqh), 92px); }
  .words > p:not(.note) {
    max-width: 29em;
    margin-top: 1.05em;
    font-size: clamp(17px, 2.5cqw, 22px);
    line-height: 1.45;
    text-wrap: balance;
  }
  .words :global(.actions) { margin-top: 22px; }
  .words :global(.pill:not(.first)) { background: rgb(28 26 24 / 0.09); }
  .note { margin-top: 14px; color: var(--ink-2); font-size: 14px; }
  .note span { display: inline-block; } /* on a narrow screen, a line for each */

  .scene {
    position: absolute;
    bottom: 0;
    left: 50%;
    width: var(--wide);
    aspect-ratio: 2 / 3;
    translate: -50% 0;
  }
  /* The table comes up out of the page. It is all there before anything on it begins. */
  img {
    width: 100%;
    height: 100%;
    mask-image: linear-gradient(transparent max(0px, 100% - 100cqh), #000 50%);
  }

  /* The tablet's screen, measured in the photograph. */
  .screen {
    position: absolute;
    top: 62.96%;
    left: 24.61%;
    width: 50.88%;
    height: 23.5%;
    container-type: size;
  }
  .lesson {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-content: center;
    gap: 4cqw;
    height: 100%;
    padding: 0 5cqw max(20px, 7cqw); /* the words are written under the pictures */
  }
  .frame { container-type: size; aspect-ratio: 1; animation: settle 700ms 200ms cubic-bezier(0.22, 1, 0.36, 1) backwards; }
  .frame + .frame { animation-delay: 320ms; }
  @keyframes settle { from { opacity: 0; translate: 0 10px; scale: 0.96; } }
  .frame :global(.picture) { border-radius: clamp(6px, 6cqw, 14px); color: var(--ink); }
  .frame :global(.label) { top: calc(100% + max(5px, 4.5cqw)); left: 1cqw; font-size: max(15px, 11.5cqw); }
  .frame :global(.disc) { inset: auto 6cqw 6cqw auto; width: max(28px, 19cqw); }
  /* On the plain screen there is room to light up the word as well. */
  .frame :global(.word)::before {
    content: '';
    position: absolute;
    inset: -0.08em -0.3em -0.22em;
    z-index: -1;
    border-radius: 99px;
    background: var(--gold);
    opacity: 0;
    scale: 0.92 0.7;
    transition: scale var(--settle), opacity 200ms ease-out;
  }
  .frame :global(.playing .word)::before { opacity: 1; scale: 1; transition: scale var(--land), opacity 100ms ease-out; }

  /* The two buttons take a line each. */
  @media (max-width: 350px) {
    .hero { height: max(650px, var(--screen) - var(--header)); }
    .words, .scene { --copy: 424px; }
  }

  @media (min-width: 640px) and (min-aspect-ratio: 1/1), (min-width: 640px) and (pointer: coarse) {
    .hero { height: clamp(320px, var(--screen) - var(--header), 100vw / 1.46); }
    .words, .scene { --wide: max(150cqh, min(100cqw, 164cqh)); }
    .words {
      display: flex;
      flex-direction: column;
      justify-content: center;
      width: calc(100cqw - var(--wide) * 0.517);
      height: 100%;
      padding: 0 clamp(16px, 2.4cqw, 48px) 0 var(--edge);
    }
    h1 { font-size: clamp(30px, min(5.5cqw, 12cqh), 92px); }
    .words > p:not(.note) { max-width: 25em; font-size: clamp(15px, min(1.42cqw, 4.6cqh), 25px); }
    .words :global(.actions) { margin-top: clamp(14px, 3.4cqh, 32px); }
    .note { margin-top: clamp(10px, 2cqh, 18px); font-size: clamp(14px, 0.95cqw, 17px); }
    .scene { top: 50%; right: 0; bottom: auto; left: auto; aspect-ratio: 3 / 2; translate: 0 -50%; }
    img { mask-image: linear-gradient(90deg, transparent, #000 46%); }
    .screen { top: 30.76%; left: 49.48%; width: 39.91%; height: 38.38%; }
  }
</style>
