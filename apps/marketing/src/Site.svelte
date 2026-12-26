<script lang="ts">
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import { onMount } from 'svelte';
  import { APP_URL, appUrl } from './app-url';
  import Screen from './Screen.svelte';
  import TableDemo from './TableDemo.svelte';

  let app = $state(APP_URL);
  onMount(() => (app = appUrl(location)));
</script>

{#snippet mark()}<svg viewBox="100 110 320 300" width="42" height="40" aria-hidden="true"><rect x="112" y="150" width="190" height="236" rx="12" fill="#0f3b2e" transform="rotate(-9 210 270)" /><g transform="rotate(7 300 260)"><rect x="208" y="132" width="196" height="244" rx="12" fill="#fff" /><circle cx="306" cy="254" r="52" fill="#d3301a" /></g></svg>{/snippet}

<div class="hero">
  <header class="wrap">
    <a class="logo" href="#top" id="top">{@render mark()}glean</a>
    <nav aria-label="Site"><a class="quiet" href="#how">How it works</a><a class="quiet" href="#yours">Your recordings</a><a class="btn main" href={app}>Open Glean</a></nav>
  </header>
  <main class="wrap opening">
    <div class="say">
      <h1>Learn a language from the person in front of you</h1>
      <p>Lay down two pictures. Listen. Add another. Glean gives you and a speaker something to point at, keeps the recordings you choose to make, and helps you practice later.</p>
      <a class="btn main big" href={app}>Open Glean<ArrowRight size={21} /></a>
      <p class="small">No account. After the first visit it opens without a connection.</p>
    </div>
    <TableDemo />
  </main>
</div>

<section class="prepare" id="how">
  <div class="wrap stage">
    <div><h2>Prepare a few pictures</h2><p>Photograph the things around you, or choose pictures you already have. Add a reminder for yourself, or an expression with no picture at all.</p><p>Two are enough to begin.</p></div>
    <Screen name="prepare" alt="Glean’s Prepare screen, with six animal photos and a reminder under each" />
  </div>
</section>

<section class="interact">
  <div class="wrap stage flip">
    <div>
      <h2>Sit down together</h2>
      <ol>
        <li><b>Learn.</b> Start with two pictures and add more as they get easy.</li>
        <li><b>Check.</b> Your helper says one, you tap what you heard. Nothing is recorded.</li>
        <li><b>Record.</b> When you’re both ready, go through one at a time. Skip any you like, or import a sound instead.</li>
      </ol>
    </div>
    <Screen name="interact" alt="Glean’s Interact screen, with four photos on the table and one selected" />
  </div>
</section>

<section class="review">
  <div class="wrap stage">
    <div><h2>Hear it again tomorrow</h2><p>Listen to the voice you learned from and find the picture. The choices are shuffled every time, and anything you mark as difficult comes up first.</p></div>
    <Screen name="review" alt="Glean’s Review screen, with four photos to choose from and the right one marked" />
  </div>
</section>

<section class="kinds">
  <div class="wrap">
    <h2>From single words to whole stories</h2>
    <dl>
      <div><dt>Words</dt><dd>Things you can point to, in any order.</dd></div>
      <div><dt>Routines</dt><dd>The steps of something people do, like making tea. Glean keeps them in order.</dd></div>
      <div><dt>Stories</dt><dd>Pictures that follow what happened, played back from first to last.</dd></div>
    </dl>
    <p class="teacher">The speaker is the teacher. Glean doesn’t translate or correct, so it works for any language, written or not. Spell things however helps you.</p>
  </div>
</section>

<section class="yours" id="yours">
  <div class="wrap">
    <h2>Your recordings stay with you</h2>
    <div class="facts">
      <p><b>On your device.</b> Pictures, notes and voices are kept in your browser. Glean has no accounts and uploads none of it.</p>
      <p><b>Yours to move.</b> Save a lesson or your whole library as one file, and open it on another device.</p>
      <p><b>Worth backing up.</b> Browsers can clear their storage, and devices get lost. The backup file isn’t encrypted, so keep it somewhere safe.</p>
    </div>
  </div>
</section>

<section class="last">
  <div class="wrap">
    <h2>Try it with six animals</h2>
    <p>The sample lesson has Indonesian recordings, so you can go through it on your own first.</p>
    <a class="btn bright big" href={app}>Open Glean<ArrowRight size={21} /></a>
  </div>
  <footer class="wrap"><span>Glean</span><a href="/animals/credits.txt" target="_blank" rel="noopener">Photo credits</a></footer>
</section>

<style>
  .hero, .interact { background: var(--lilac); }
  header { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding-block: 14px; }
  .logo { display: inline-flex; align-items: center; gap: 8px; min-height: 48px; font: 700 1.75rem/1 var(--words); letter-spacing: -0.03em; text-decoration: none; color: var(--leaf); }
  nav { display: flex; align-items: center; gap: clamp(14px, 2.5vw, 32px); }
  .quiet { font-weight: 600; text-decoration: none; padding-block: 12px; }
  .quiet:hover { text-decoration: underline; }
  .opening { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.12fr); align-items: center; gap: clamp(32px, 5vw, 80px); padding-block: clamp(20px, 3vw, 44px) clamp(48px, 7vw, 96px); }
  .say { display: grid; gap: 22px; justify-items: start; }
  .say > p:not(.small) { font-size: 1.25rem; max-width: 34em; }
  .small { font-size: 1rem; margin-top: -8px; }
  .big { min-height: 60px; padding-inline: 28px; font-size: 1.2rem; }
  section { padding-block: clamp(56px, 8vw, 112px); }
  .stage { display: grid; grid-template-columns: minmax(0, 0.72fr) minmax(0, 1.28fr); align-items: center; gap: clamp(28px, 6vw, 88px); }
  .stage > div { display: grid; gap: 16px; }
  .flip { grid-template-columns: minmax(0, 1.28fr) minmax(0, 0.72fr); }
  .flip > div { order: 2; }
  .stage ol { display: grid; gap: 14px; }
  .stage p { max-width: 36em; }
  .review, .last { background: var(--leaf); color: #fff; }
  .review { --frame: var(--lilac); }
  .kinds .wrap { display: grid; gap: 36px; }
  dl { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px clamp(24px, 4vw, 56px); }
  dl div { border-top: 3px solid var(--leaf); padding-top: 14px; }
  dt { font: 700 clamp(1.6rem, 1.2rem + 1.4vw, 2.2rem)/1.3 var(--words); }
  .teacher { font-size: 1.25rem; max-width: 38em; }
  .yours { background: var(--lilac-pale); }
  .facts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px clamp(24px, 4vw, 56px); margin-top: 28px; }
  .facts b { display: block; font: 700 1.3rem/1.5 var(--words); }
  .last { padding-bottom: 0; }
  .last .wrap:first-child { display: grid; justify-items: center; gap: 18px; text-align: center; }
  .last p { max-width: 32em; }
  footer { display: flex; justify-content: space-between; margin-top: clamp(56px, 8vw, 104px); padding-block: 22px; font-size: 1rem; }
  footer a { padding-block: 6px; }
  @media (max-width: 860px) {
    .opening, .stage { grid-template-columns: minmax(0, 1fr); }
    .flip > div { order: 0; }
    dl, .facts { grid-template-columns: minmax(0, 1fr); }
  }
  @media (max-width: 640px) { .quiet { display: none; } }
</style>
