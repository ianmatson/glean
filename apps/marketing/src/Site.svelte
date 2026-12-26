<script lang="ts">
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import { onMount } from 'svelte';
  import { APP_URL, appUrl } from './app-url';
  import Dial from './Dial.svelte';
  import { WORDS } from './dial';
  import Instrument from './Instrument.svelte';
  import LevelPoster from './LevelPoster.svelte';
  import Mark from './Mark.svelte';
  import Screen from './Screen.svelte';

  let app = $state(APP_URL);
  onMount(() => (app = appUrl(location)));

  const stages = [
    { title: 'Prepare', screen: 'prepare', text: 'Photograph the things around you, or choose pictures you already have. Two are enough to begin. Add an expression for anything you can’t photograph.', alt: 'The Prepare screen, with six numbered animal photos and a reminder under each' },
    { title: 'Interact', screen: 'interact', text: 'Sit down together. Listen, point, and add another picture when these get easy. Then your helper says one and you tap what you heard. Nothing is recorded.', alt: 'The Interact screen, with four photos on the table and the dial for the selected one' },
    { title: 'Record', screen: 'record', text: 'When you’re both ready, take one picture at a time. Keep several takes, skip any you like, or import a sound you already have.', alt: 'The Record screen, with a red dial drawing the voice as it is recorded' },
    { title: 'Review', screen: 'review', text: 'Hear the voice you learned from and find the picture. The choices are shuffled, and anything you marked as difficult comes up first.', alt: 'The Review screen, with a large dial, four photos to choose from and the right one marked' },
  ];
</script>

<div class="first wrap">
  <header id="top">
    <a class="logo" href="#top"><span><Mark /></span>glean</a>
    <nav aria-label="Site"><a class="quiet" href="#how">How it works</a><a class="quiet" href="#yours">Your recordings</a><a class="btn main" href={app}><ArrowRight />Open Glean</a></nav>
  </header>
  <main>
    <h1>Learn a language from the person in front of you</h1>
    <Instrument />
    <div class="say">
      <p>Lay down two pictures. Listen. Add another. Glean gives you and a speaker something to point at, keeps the recordings you choose to make, and plays them back when you practice.</p>
      <a class="btn main big" href={app}><ArrowRight />Open Glean</a>
      <p class="small">No account. After the first visit it opens without a connection.</p>
    </div>
  </main>
</div>

<section class="wrap voices">
  <div class="head"><h2>Every word has a shape</h2><p>Each ring is a real recording, drawn from start to finish like the face of a clock. Longer marks are louder. Press one to hear it.</p></div>
  <ul>
    {#each WORDS as word (word.id)}<li><Dial {word} place="shape" small /><p><b lang="id">{word.word}</b>{word.means}<span>Spoken by {word.speaker}</span></p></li>{/each}
  </ul>
  <p class="note">Indonesian, from Lingua Libre. <a href="/demo/credits.txt" target="_blank" rel="noopener">Recording credits</a></p>
</section>

<section class="wrap how" id="how">
  <h2>Prepare, sit down, listen again</h2>
  <ol>
    {#each stages as stage, i (stage.screen)}<li><h3><span>{i + 1}</span>{stage.title}</h3><p>{stage.text}</p><Screen name={stage.screen} alt={stage.alt} /></li>{/each}
  </ol>
</section>

<section class="wrap kinds">
  <h2>From single words to whole stories</h2>
  <dl>
    <div><LevelPoster level="words" /><dt>Words</dt><dd>Things you can point to, in any order.</dd></div>
    <div><LevelPoster level="routines" /><dt>Routines</dt><dd>The steps of something people do, like making tea. Glean keeps them in order.</dd></div>
    <div><LevelPoster level="stories" /><dt>Stories</dt><dd>Pictures that follow what happened, played back from first to last.</dd></div>
  </dl>
  <p class="teacher">The speaker is the teacher. Glean doesn’t translate or correct, so it works for any language, written or not. Spell things however helps you.</p>
</section>

<section class="wrap yours" id="yours">
  <h2>Your recordings stay with you</h2>
  <ul>
    <li><h3>On your device</h3>Pictures, notes and voices are kept in your browser. Glean has no accounts and uploads none of it.</li>
    <li><h3>Anywhere you go</h3>Open Glean once while connected. After that it records and plays without a signal.</li>
    <li><h3>Yours to move</h3>Save a lesson or your whole library as one file, and open it on another device.</li>
    <li><h3>Worth backing up</h3>Browsers can clear their storage, and devices get lost. The backup file isn’t encrypted, so keep it somewhere safe.</li>
  </ul>
</section>

<section class="wrap last">
  <div>
    <h2>Try it with six animals</h2>
    <p>The sample lesson has Indonesian recordings, so you can go through it on your own first.</p>
  </div>
  <a class="dial" href={app} aria-label="Open Glean"><Mark /><span aria-hidden="true">Open Glean</span></a>
</section>

<footer class="wrap"><span>Glean</span><a href="/demo/credits.txt" target="_blank" rel="noopener">Recording credits</a><a href="/animals/credits.txt" target="_blank" rel="noopener">Photo credits</a><a href="/licenses.txt" target="_blank" rel="noopener">Licenses</a></footer>

<style>
  header { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding-block: 18px; }
  .logo { display: inline-flex; align-items: center; gap: 9px; min-height: 48px; font-size: 1.875rem; font-weight: 700; line-height: 1; letter-spacing: -0.055em; text-decoration: none; }
  .logo span { width: 48px; height: 43px; }
  nav { display: flex; align-items: center; gap: clamp(18px, 3vw, 44px); }
  .quiet { padding-block: 13px; text-decoration: none; }
  .quiet:hover { text-decoration: underline; }
  /* The headline and the small print hold the left edge; the instrument has the rest. */
  main { display: grid; grid-template-columns: minmax(0, 4fr) minmax(0, 8fr); grid-template-rows: auto 1fr; gap: 24px clamp(24px, 4vw, 64px); padding-block: clamp(12px, 3vh, 36px) clamp(40px, 6vh, 72px); }
  main > :global(.instrument) { grid-area: 1 / 2 / span 2; }
  h1 { max-width: 9em; }
  .say { align-self: end; display: grid; gap: 20px; justify-items: start; }
  .say p { max-width: 34ch; }
  .small { font-size: 0.9375rem; color: var(--ink-soft); }
  section { padding-block: clamp(44px, 5.6vw, 84px); }
  section::before { content: ''; display: block; width: 44px; height: 7px; margin-bottom: 18px; background: var(--ink); }
  .head { display: grid; grid-template-columns: minmax(0, 7fr) minmax(0, 5fr); gap: 16px clamp(24px, 4vw, 64px); align-items: end; }
  .voices ul { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 28px clamp(12px, 1.8vw, 28px); margin-top: clamp(24px, 4vw, 56px); }
  .voices li p { margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--ink); line-height: 1.35; }
  .voices b { display: block; font-size: 1.5rem; font-weight: 500; line-height: 1.15; letter-spacing: -0.03em; }
  .voices li span { display: block; margin-top: 6px; font-size: 0.875rem; color: var(--ink-soft); }
  .note { margin-top: 28px; font-size: 0.9375rem; color: var(--ink-soft); }
  .how ol { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: clamp(40px, 5vw, 72px) clamp(24px, 3vw, 44px); margin-top: clamp(28px, 4vw, 56px); }
  .how li { display: grid; grid-template-rows: auto 1fr auto; gap: 6px; padding-top: 10px; border-top: 1px solid var(--ink); }
  .how h3 { display: flex; gap: 0.7em; }
  .how li p { max-width: 54ch; margin-bottom: 18px; }
  dl { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 32px clamp(24px, 5vw, 80px); margin-top: clamp(28px, 4vw, 56px); }
  dt { margin-top: 20px; padding-top: 10px; border-top: 1px solid var(--ink); font-size: 1.5rem; font-weight: 500; letter-spacing: -0.03em; }
  .teacher { max-width: 26em; margin-top: clamp(48px, 7vw, 104px); font-size: clamp(1.5rem, 1.1rem + 1.5vw, 2.25rem); font-weight: 500; line-height: 1.18; letter-spacing: -0.03em; }
  .yours ul { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 28px clamp(20px, 2.6vw, 40px); margin-top: clamp(28px, 4vw, 56px); }
  .yours li { padding-top: 10px; border-top: 1px solid var(--ink); }
  .yours h3 { margin-bottom: 4px; }
  .last { display: grid; grid-template-columns: minmax(0, 7fr) minmax(0, 5fr); align-items: end; gap: 0 clamp(24px, 4vw, 64px); }
  .last::before { grid-column: 1 / -1; }
  .last > div { align-self: start; display: grid; gap: 16px; }
  .last p { max-width: 36ch; }
  .last .dial { display: grid; justify-items: center; gap: 10px; max-width: 420px; border-radius: 40px; font-size: 1.25rem; font-weight: 700; text-decoration: none; }
  .last .dial:hover span { text-decoration: underline; text-underline-offset: 0.22em; text-decoration-thickness: 1px; }
  footer { display: flex; flex-wrap: wrap; gap: 4px 28px; padding-block: 18px 28px; font-size: 0.9375rem; }
  footer span { flex: 1 0 auto; font-weight: 700; }
  footer a { padding-block: 4px; }
  @media (max-width: 520px) { footer { gap: 4px 20px; } footer span { flex-basis: 100%; } }
  @media (max-width: 960px) {
    main { grid-template: none / minmax(0, 1fr); }
    main > :global(.instrument) { grid-area: auto; }
    h1 { max-width: 11em; }
    .voices ul { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .yours ul { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 720px) {
    .head, .how ol, dl { grid-template-columns: minmax(0, 1fr); }
    dl { gap: 44px; }
    dl :global(svg) { max-width: 230px; }
    .last { grid-template-columns: minmax(0, 1fr); gap: 28px; }
    .last::before { margin-bottom: -10px; }
    .last .dial { max-width: 280px; }
  }
  @media (max-width: 640px) { .quiet { display: none; } .voices ul { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 480px) { .yours ul { grid-template-columns: minmax(0, 1fr); } }
</style>
