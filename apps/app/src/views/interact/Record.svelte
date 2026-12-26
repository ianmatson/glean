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
  <div class="picture"><div class="photo"><Picture {item} whole /></div></div>
  <div class="work">
    <div class="row spread"><h2 class="words">{item.cue || 'No reminder yet'}</h2><FlagButton {item} /></div>
    <Sounds {item} />
    {#key item.id}
      <label class="field"><span>How it’s said <span class="soft">(optional)</span></span><input class="words" value={item.expression} maxlength="500" autocapitalize="off" autocomplete="off" spellcheck="false" onchange={(event) => { const { value } = event.currentTarget; const { id } = item; void attempt(() => library.updateItem(id, () => ({ expression: value.trim() }))); }} /></label>
    {/key}
    <div class="move">
      <button class="btn icon" aria-label="Previous" disabled={place === 0} onclick={() => show(place - 1)}><ArrowLeft /></button>
      {#if place < items.length - 1}<button class="btn main" onclick={() => show(place + 1)}><ArrowRight />{has(item) ? 'Next' : 'Skip for now'}</button>
      {:else}<a class="btn main" href={lessonPath(lesson.id, 'review')}><ArrowRight />Finish and review</a>{/if}
    </div>
  </div>
  <div class="strip">
    <p>{done} of {items.length} recorded. Skip any you like.</p>
    <ol>
      {#each items as entry, i (entry.id)}
        <li><button class={{ now: i === place }} aria-current={i === place ? 'step' : undefined} onclick={() => show(i)}><Picture item={entry} />{#if has(entry)}<span class="tick"><Check size={15} strokeWidth={3} /><span class="hidden">Recorded</span></span>{/if}</button></li>
      {/each}
    </ol>
  </div>
</main>

<style>
  main { flex: 1; display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); grid-template-rows: auto 1fr; gap: 24px clamp(20px, 4vw, 56px); align-content: start; padding-block: 22px calc(24px + env(safe-area-inset-bottom)); }
  .photo { container-type: inline-size; }
  .photo :global(.whole) { height: auto; max-height: max(200px, 100dvh - 400px); }
  .photo :global(.text) { aspect-ratio: 1; }
  .work { grid-row: span 2; display: grid; gap: 18px; align-content: start; }
  .spread { justify-content: space-between; flex-wrap: nowrap; }
  .work > .field { padding-top: 14px; border-top: 1px solid var(--hair); }
  .move { display: flex; align-items: center; gap: 14px; }
  .strip { display: grid; gap: 12px; align-self: start; padding-top: 14px; border-top: 1px solid var(--ink); }
  .strip ol { display: grid; grid-template-columns: repeat(6, minmax(44px, 64px)); gap: 7px; padding: 5px; margin: -5px; }
  .strip button { container-type: inline-size; position: relative; display: block; width: 100%; aspect-ratio: 1; padding: 0; border: 0; background: var(--shade); overflow: hidden; }
  .strip .now { outline: 3px solid var(--ink); outline-offset: 2px; }
  .tick { position: absolute; right: 4px; bottom: 4px; display: grid; place-content: center; width: 24px; height: 24px; border-radius: 50%; background: var(--ink); color: var(--paper); }
  @media (max-width: 760px) { main { grid-template: none / minmax(0, 1fr); gap: 16px; } .photo :global(.whole) { max-height: 26dvh; } .photo :global(.text) { width: 26dvh; } .work { grid-row: auto; } .strip ol { display: flex; gap: 12px; overflow-x: auto; } .strip li { flex: none; width: 64px; } }
</style>
