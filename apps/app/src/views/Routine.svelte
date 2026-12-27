<script lang="ts">
  import { ClipboardList, Move, Plus, Trash2 } from '@lucide/svelte';
  import Activities from '../components/Activities.svelte';
  import AddPictures from '../components/AddPictures.svelte';
  import Arrange from '../components/Arrange.svelte';
  import Face from '../components/Face.svelte';
  import Glyph from '../components/Glyph.svelte';
  import Hear from '../components/Hear.svelte';
  import ItemSheet from '../components/ItemSheet.svelte';
  import LessonHead from '../components/LessonHead.svelte';
  import Passes from '../components/Passes.svelte';
  import PasteSheet from '../components/PasteSheet.svelte';
  import Setting from '../components/Setting.svelte';
  import WordSheet from '../components/WordSheet.svelte';
  import { library } from '../lib/library.svelte';
  import { attempt, discard } from '../lib/notice.svelte';
  import { lessonPath, router } from '../lib/route.svelte';
  import { isChecked, type Item, type Lesson } from '../lib/types';

  let { lesson }: { lesson: Lesson } = $props();
  const steps = $derived(library.cardsOf(lesson.id));
  const pass = $derived(lesson.passes?.find((entry) => entry.id === router.query.get('pass')));
  const told = $derived(steps.flatMap((step) => library.told(step, pass?.id ?? '') ?? []));
  let editing = $state<string | null>(null);
  let sheet = $state<'' | 'paste' | 'word'>('');
  let arranging = $state.raw<Item[] | null>(null);

  const pick = (id: string) => router.refine(lessonPath(lesson.id, undefined, { pass: id }));

  async function open(step: Item) {
    const id = library.told(step, pass?.id ?? '')?.id ?? (await attempt(() => library.addItem(lesson.id, { stepId: step.id, passId: pass!.id })));
    if (id) editing = id;
  }

  async function arranged() {
    const order = arranging!.map((item) => item.id);
    await attempt(() => library.reorder(lesson.id, order));
    arranging = null;
  }

  function removePass() {
    if (!pass) return;
    const { id, name } = pass;
    pick('');
    void discard(`${name} was deleted.`, () => library.deletePass(lesson.id, id));
  }
</script>

<main class="wrap">
  <LessonHead {lesson}>
    {#snippet menu(close)}
      <button role="menuitem" disabled={steps.length < 2} onclick={() => { close(); arranging = steps; }}><Move />Change the order</button>
      {#if pass}<button role="menuitem" onclick={() => { close(); removePass(); }}><Trash2 />Delete “{pass.name}”</button>{/if}
    {/snippet}
  </LessonHead>

  {#if arranging}
    <section><Arrange bind:items={arranging} /><div class="done"><button class="btn primary" onclick={arranged}>Done</button></div></section>
  {:else}
    <Setting {lesson} label="Where it happens" placeholder="Who is there, and what they need before they start" />
    {#if steps.length}
      <div class="ways"><Passes {lesson} pass={pass?.id ?? ''} onpick={pick} /><Activities {lesson} items={told} pass={pass?.id} /></div>
    {/if}
    <section aria-labelledby="steps">
      <div class="head">
        <h2 id="steps">{steps.length ? `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}` : 'What happens first?'}</h2>
        <div class="add">
          <button class={['btn small', { primary: !steps.length }]} onclick={() => (sheet = 'word')}><Plus />Add a step</button>
          <AddPictures class="btn small" onpicture={(image, cue) => library.addItem(lesson.id, { image, cue })} />
          <button class="btn small" onclick={() => (sheet = 'paste')}><ClipboardList />Paste a list</button>
        </div>
      </div>
      {#if steps.length}
        <ol>
          {#each steps as step, n (step.id)}
            {const telling = $derived(library.told(step, pass?.id ?? ''))}
            {const clip = $derived(telling && library.mainClip(telling))}
            <li class="rise" style:--n={Math.min(n, 10)}>
              <span class="number nums" aria-hidden="true">{n + 1}</span>
              <button class="open" onclick={() => open(step)} aria-label="Open step {n + 1}{step.cue ? `, ${step.cue}` : ''}">
                <span class="photo"><Face item={step} keep blank="Add a picture" /></span>
                <span class="what">
                  {#if step.image || !step.cue}<b dir="auto">{step.cue || 'What happens here?'}</b>{/if}
                  {#if step.note}<span class="note soft" dir="auto">{step.note}</span>{/if}
                  {#if telling?.expression}<span class="said" dir="auto">{telling.expression}{#if isChecked(telling)}<span class="checked"><Glyph name="check" size={14} /><span class="hidden">Checked</span></span>{/if}</span>
                  {:else}<span class="soft">{clip ? 'Not written down yet' : 'Not recorded yet'}</span>{/if}
                </span>
              </button>
              {#if step.flagged || telling?.flagged}<span class="flag"><span class="hidden">Bookmarked</span></span>{/if}
              <Hear {clip} name={step.cue || `step ${n + 1}`} size={52} />
            </li>
          {/each}
        </ol>
      {:else}<p class="soft hint">Name each step in a few words, or take a picture of it as it happens. You can record them later, in one go.</p>{/if}
    </section>
  {/if}
</main>

{#if editing}<ItemSheet bind:id={editing} among={told} onclose={() => (editing = null)} />{/if}
{#if sheet === 'paste'}<PasteSheet steps onadd={(entries) => library.addList(lesson.id, entries)} onclose={() => (sheet = '')} />{/if}
{#if sheet === 'word'}<WordSheet title="Add a step" cueLabel="What happens" cuePlaceholder="Pouring the water" onadd={(entry) => library.addItem(lesson.id, entry)} onclose={() => (sheet = '')} />{/if}

<style>
  main { display: grid; gap: clamp(24px, 4vh, 40px); align-content: start; padding-block: calc(18px + env(safe-area-inset-top)) 80px; }
  .ways { display: grid; gap: 14px; }
  .head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px 24px; margin-bottom: 8px; }
  .head h2 { font-size: 1.5rem; letter-spacing: -0.026em; }
  .add { display: flex; gap: 8px; }
  .add > :global(*) { flex: none; }
  .hint { max-width: 48ch; }
  li { position: relative; display: grid; grid-template-columns: clamp(40px, 6vw, 72px) minmax(0, 1fr) auto; align-items: center; gap: 8px; padding-block: 12px; }
  .number { align-self: start; padding-top: 6px; font-size: clamp(1.75rem, 1.2rem + 2vw, 2.75rem); font-weight: 600; line-height: 1; letter-spacing: -0.04em; }
  .open { display: grid; grid-template-columns: minmax(96px, 260px) minmax(0, 1fr); align-items: center; gap: clamp(16px, 3vw, 36px); border-radius: var(--round); text-align: left; }
  .photo { display: block; aspect-ratio: 4 / 3; border-radius: var(--round); transition: scale 0.42s var(--settle); }
  .open:active .photo { scale: 0.985; }
  .what { display: grid; gap: 3px; justify-items: start; }
  .what b { font-size: 1.1875rem; line-height: 1.3; letter-spacing: -0.014em; }
  .note { font-size: 0.9375rem; line-height: 1.4; }
  .said { font-size: clamp(1.3125rem, 1.1rem + 0.8vw, 1.75rem); line-height: 1.25; }
  .checked { display: inline-block; margin-left: 7px; color: var(--teal); }
  .flag { position: absolute; left: clamp(56px, calc(6vw + 16px), 88px); top: 20px; width: 18px; height: 18px; border-radius: 50%; background: var(--gold); box-shadow: 0 0 0 3px var(--paper); }
  .done { position: sticky; bottom: 20px; display: flex; justify-content: center; margin-top: 28px; }
  .done .btn { box-shadow: 0 0 0 5px var(--paper); }
  @media (max-width: 699px) {
    .add { margin-inline: calc(-1 * var(--gutter)); padding: 3px var(--gutter); overflow-x: auto; scrollbar-width: none; max-width: 100vw; }
    li { grid-template-columns: minmax(0, 1fr) auto; }
    .number { position: absolute; z-index: 1; left: 8px; top: 20px; display: grid; place-content: center; min-width: 28px; height: 28px; padding: 0; border-radius: 14px; background: var(--raised); font-size: 0.875rem; letter-spacing: 0; pointer-events: none; }
    .open { grid-template-columns: 116px minmax(0, 1fr); gap: 14px; }
    .photo { aspect-ratio: 1; }
    .flag { left: 100px; }
  }
</style>
