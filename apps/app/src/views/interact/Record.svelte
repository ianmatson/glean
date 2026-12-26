<script lang="ts">
  import { ArrowLeft, ArrowRight, Check } from '@lucide/svelte';
  import FlagButton from '../../components/FlagButton.svelte';
  import Picture from '../../components/Picture.svelte';
  import Sounds from '../../components/Sounds.svelte';
  import { library } from '../../lib/library.svelte';
  import { attempt } from '../../lib/notice.svelte';
  import { player } from '../../lib/player.svelte';
  import { recorder } from '../../lib/recorder.svelte';
  import { lessonPath } from '../../lib/route.svelte';
  import type { Item, Lesson } from '../../lib/types';

  let { lesson, items }: { lesson: Lesson; items: Item[] } = $props();
  const has = (item: Item) => library.clipsOf(item.id).some((clip) => clip.source !== 'sample');
  const firstOpen = () => Math.max(0, items.findIndex((item) => !has(item)));
  let index = $state(firstOpen());
  const place = $derived(Math.min(index, items.length - 1));
  const item = $derived(items[place]!);
  const done = $derived(items.filter(has).length);

  async function show(next: number) {
    player.stop();
    await recorder.stop();
    index = next;
  }
</script>

<main class="wrap">
  <div class="print"><div class="photo"><Picture {item} whole /></div></div>
  <div class="work">
    <div class="row spread"><h2 class="words">{item.cue || 'No reminder yet'}</h2><FlagButton {item} /></div>
    <Sounds {item} />
    {#key item.id}
      <label class="field"><span>How it’s said <span class="soft">(optional)</span></span><input class="words" value={item.expression} maxlength="500" autocapitalize="off" autocomplete="off" spellcheck="false" onchange={(event) => { const { value } = event.currentTarget; const { id } = item; void attempt(() => library.updateItem(id, () => ({ expression: value.trim() }))); }} /></label>
    {/key}
    <div class="move">
      <button class="btn icon" aria-label="Previous" disabled={place === 0} onclick={() => show(place - 1)}><ArrowLeft size={21} /></button>
      {#if place < items.length - 1}<button class="btn main" onclick={() => show(place + 1)}>{has(item) ? 'Next' : 'Skip for now'}<ArrowRight size={20} /></button>
      {:else}<a class="btn main" href={lessonPath(lesson.id, 'review')}>Finish and review<ArrowRight size={20} /></a>{/if}
    </div>
  </div>
  <div class="strip">
    <p>{done} of {items.length} recorded. Skip any you like.</p>
    <ol>
      {#each items as entry, i (entry.id)}
        <li><button class={{ now: i === place }} aria-current={i === place ? 'step' : undefined} onclick={() => show(i)}><Picture item={entry} />{#if has(entry)}<span class="tick"><Check size={16} strokeWidth={3.5} /><span class="hidden">Recorded</span></span>{/if}</button></li>
      {/each}
    </ol>
  </div>
</main>

<style>
  main { flex: 1; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 24px clamp(20px, 3vw, 40px); align-content: start; padding-block: 22px calc(24px + env(safe-area-inset-bottom)); }
  .print { justify-self: center; align-self: center; width: min(100%, 100dvh - 330px); min-width: min(100%, 240px); padding: 12px; background: #fff; border-radius: 4px; rotate: -1deg; box-shadow: 0 2px 0 rgb(10 44 34 / 0.18), 0 14px 28px -8px rgb(10 44 34 / 0.45); }
  .photo { container-type: inline-size; aspect-ratio: 1; overflow: hidden; background: var(--lilac-pale); }
  .work { display: grid; gap: 20px; align-content: start; align-self: center; padding: clamp(16px, 2.4vw, 28px); border-radius: 16px; background: #fff; }
  .spread { justify-content: space-between; flex-wrap: nowrap; }
  .move { display: flex; gap: 10px; }
  .move .main { flex: 1; }
  .strip { grid-column: 1 / -1; display: grid; gap: 10px; }
  .strip ol { display: flex; gap: 10px; overflow-x: auto; padding: 5px; margin: -5px; }
  .strip button { container-type: inline-size; position: relative; display: block; width: 64px; height: 64px; padding: 0; border: 3px solid #fff; border-radius: 4px; background: #fff; overflow: hidden; }
  .strip .now { outline: 4px solid var(--leaf); outline-offset: 0; }
  .tick { position: absolute; right: 2px; bottom: 2px; display: grid; place-content: center; width: 24px; height: 24px; border-radius: 50%; background: var(--leaf); color: #fff; }
  @media (max-width: 760px) { main { grid-template-columns: minmax(0, 1fr); } .print { width: min(72%, 38dvh); min-width: 0; } }
</style>
