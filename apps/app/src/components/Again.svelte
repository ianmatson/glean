<script lang="ts">
  import { library } from '../lib/library.svelte';
  import { nextFor } from '../lib/next';
  import { player } from '../lib/player.svelte';
  import { lessonPath } from '../lib/route.svelte';
  import type { Lesson } from '../lib/types';
  import Cover from './Cover.svelte';
  import Disc from './Disc.svelte';
  import Face from './Face.svelte';
  import Glyph from './Glyph.svelte';

  /** Picks up the last lesson where it was left, with its voices a tap away. */
  let { lesson }: { lesson: Lesson } = $props();
  const next = $derived(nextFor(lesson));
  const heard = $derived(library.heard(library.itemsOf(lesson.id)));
  let at = $state(0);
  const item = $derived(heard[at % Math.max(1, heard.length)]);
  const clip = $derived(item && library.mainClip(item));
  const playing = $derived(player.isOn(clip?.id));
  let started = $state(false);

  function play() {
    if (playing) return player.stop();
    // The first tap plays what's showing. After that, each one moves on.
    if (started && heard.length > 1) at = (at + 1) % heard.length;
    started = true;
    if (clip) void player.play(clip);
  }
</script>

<section aria-labelledby="again">
  <div class="look">
    {#if item}
      {#key item.id}<div class="face"><Face {item} size="whole" keep /></div>{/key}
      <div class="listen">
        <div class="caption" aria-live="polite">{#if item.expression}<span class="said" dir="auto">{item.expression}</span>{/if}</div>
        <span class="seam"><Disc label={playing ? 'Stop' : started && heard.length > 1 ? 'Hear the next one' : 'Hear it'} progress={playing && player.length ? player.time / player.length : 0} onclick={play}><Glyph name={playing ? 'stop' : 'play'} size={32} /></Disc></span>
      </div>
    {:else}<div class="face"><Cover {lesson} /></div>{/if}
  </div>
  <div class="on">
    <p class="soft">Pick up where you left off</p>
    <h2 id="again" dir="auto"><a href={lessonPath(lesson.id)}>{lesson.title}</a></h2>
    <p class="why">{next.why}</p>
    <div class="do"><a class="btn primary" href={next.href}>{next.label}</a>{#if next.href !== lessonPath(lesson.id)}<a class="btn on-raised" href={lessonPath(lesson.id)} aria-label="Open {lesson.title}">Open</a>{/if}</div>
  </div>
</section>

<style>
  section { display: grid; grid-template-columns: minmax(0, 6fr) minmax(0, 5fr); min-height: 380px; border-radius: 28px; background: var(--raised); overflow: hidden; }
  .look { position: relative; z-index: 1; min-height: 260px; background: var(--sunken); }
  .face { position: absolute; inset: 0; animation: appear 0.32s ease-out; }
  .listen { position: absolute; inset: auto 0 20px 20px; display: flex; align-items: end; justify-content: space-between; gap: 16px; }
  /* Half on the picture and half off it, so it stands out from either. */
  .seam { flex: none; margin: 0 -38px 8px 0; border-radius: 50%; box-shadow: 0 0 0 8px var(--raised); }
  .caption { min-width: 0; }
  .caption .said { display: inline-block; padding: 7px 18px 10px; border-radius: 22px; background: var(--raised); font-size: 1.5rem; line-height: 1.2; }
  .on { display: flex; flex-direction: column; align-items: flex-start; justify-content: flex-end; gap: 8px; padding: 30px 28px 30px 56px; }
  .on > .soft { margin-bottom: auto; }
  h2 { font-size: clamp(1.75rem, 1.3rem + 1.4vw, 2.375rem); line-height: 1.04; letter-spacing: -0.034em; overflow-wrap: anywhere; }
  h2 a { text-decoration: none; }
  .do { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 14px; }
  @media (max-width: 699px) {
    section { grid-template-columns: minmax(0, 1fr); min-height: 0; }
    /* Short enough for the way in to show above the tabs. */
    .look { height: clamp(170px, var(--short) - 452px - var(--over, 0px), 75vw); min-height: 0; }
    .listen { inset: auto 20px 14px 14px; }
    .seam { margin: 0 0 -52px; }
    .on { padding: 20px 22px 22px; gap: 4px; }
    .on > .soft { max-width: calc(100% - 84px); margin-bottom: 4px; font-size: 0.9375rem; }
  }
</style>
