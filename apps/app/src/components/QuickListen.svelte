<script lang="ts">
  import { library } from '../lib/library.svelte';
  import { player } from '../lib/player.svelte';
  import Dial from './Dial.svelte';
  import Picture from './Picture.svelte';

  // The lesson worked on last that has something to hear.
  const lesson = $derived(library.lessons.toSorted((a, b) => b.updatedAt - a.updatedAt).find((entry) => library.itemsOf(entry.id).some((item) => library.mainClip(item))));
  const heard = $derived(lesson ? library.itemsOf(lesson.id).filter((item) => library.mainClip(item)) : []);
  let turn = $state(-1);
  const item = $derived(heard[Math.max(0, turn) % heard.length]);
  const clip = $derived(item && library.mainClip(item));

  function next() {
    turn++;
    if (clip) void player.play(clip);
  }
</script>

{#if lesson && item && clip}
  <section aria-label="Quick listen">
    <div class="photo"><Picture {item} /></div>
    <div class="voice"><Dial {clip} size="large" label={turn < 0 ? 'Play the first one' : 'Play the next one'} onplay={next} /></div>
    <p class="said"><b class="words">{item.expression || item.cue || 'Untitled'}</b>{#if item.expression && item.cue}<span>{item.cue}</span>{/if}</p>
    <p class="soft from">{turn < 0 ? 'Press the dial to listen.' : heard.length > 1 ? 'Press again for the next one.' : 'Press to hear it again.'}<br />{(Math.max(0, turn) % heard.length) + 1} of {heard.length} in {lesson.title}</p>
  </section>
{/if}

<style>
  section { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.36fr); gap: 14px clamp(12px, 2vw, 28px); }
  .photo { container-type: inline-size; position: relative; overflow: hidden; background: var(--shade); }
  .photo :global(img) { position: absolute; }
  p { border-top: 1.5px solid var(--ink); padding-top: 8px; line-height: 1.35; }
  .said b { display: block; font-size: 1.75rem; font-weight: 500; line-height: 1.1; letter-spacing: -0.03em; }
  .from { font-size: 0.9375rem; }
</style>
