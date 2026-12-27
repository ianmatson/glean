<script lang="ts">
  import { AudioLines, ChevronLeft, ChevronRight, CornerUpLeft, Trash2 } from '@lucide/svelte';
  import { onDestroy } from 'svelte';
  import { clock } from '../lib/files';
  import { library } from '../lib/library.svelte';
  import { discard, writes } from '../lib/notice.svelte';
  import { player } from '../lib/player.svelte';
  import { recorder } from '../lib/recorder.svelte';
  import { lessonPath } from '../lib/route.svelte';
  import { openAsTelling } from '../lib/story';
  import { isChecked, type Item } from '../lib/types';
  import AddPictures from './AddPictures.svelte';
  import Bookmark from './Bookmark.svelte';
  import Face from './Face.svelte';
  import Glyph from './Glyph.svelte';
  import ImportSound from './ImportSound.svelte';
  import RecordDisc from './RecordDisc.svelte';
  import SavedParts from './SavedParts.svelte';
  import Sheet from './Sheet.svelte';
  import Takes from './Takes.svelte';
  import Write from './Write.svelte';

  /** Everything about one item, and a way on to the ones beside it. */
  let { id = $bindable(), among = [], onclose }: { id: string; among?: readonly Item[]; onclose: () => void } = $props();
  const item = $derived(library.item(id));
  const at = $derived(among.findIndex((other) => other.id === id));
  const lesson = $derived(item && library.lesson(item.lessonId));
  const step = $derived(lesson?.level === 'routines');
  /** A step told another way shares its picture and its name with the step itself. */
  const whole = $derived(library.item(item?.stepId) ?? item);
  const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' });
  const story = $derived(item?.origin && library.item(item.origin.itemId) ? item.origin : undefined);

  async function go(by: number) {
    const next = among[at + by];
    if (!next) return;
    player.stop();
    await recorder.stop();
    id = next.id;
  }

  function remove() {
    if (!item) return;
    const name = library.cueOf(item) || item.expression || 'The item';
    const beside = among[at + 1] ?? among[at - 1];
    player.stop();
    void discard(`${name.length > 40 ? 'It' : name} was deleted.`, () => library.deleteItem(item.id));
    if (beside) id = beside.id;
    else onclose();
  }

  onDestroy(() => {
    player.stop();
    void recorder.stop();
  });
</script>

{#if item}
  <Sheet title={among.length > 1 && at >= 0 ? `${at + 1} of ${among.length}` : 'Details'} wide {onclose}>
    {#snippet head()}
      {#if among.length > 1}
        <button class="round small" aria-label="Previous" disabled={at <= 0} onclick={() => go(-1)}><ChevronLeft /></button>
        <button class="round small" aria-label="Next" disabled={at >= among.length - 1} onclick={() => go(1)}><ChevronRight /></button>
      {/if}
    {/snippet}
    {#snippet children(close)}
      {#key item.id}
        <div class="item">
          <div class="side">
            <div class="picture"><Face {item} size="whole" blank="No words yet" /></div>
            <div class="under">
              <AddPictures class="btn small on-raised" many={false} label={whole!.image ? 'Change picture' : 'Add a picture'} onpicture={(picture) => library.setPicture(whole!.id, picture)} />
              <Bookmark {item} />
            </div>
          </div>
          <div class="fields">
            <Write said value={item.expression} label={library.passOf(item) ?? 'What the speaker says'} placeholder="Write what you hear" onsave={writes(item.id, 'expression')} />
            {#if item.expression}
              <p class={['state small', { checked: isChecked(item) }]}>
                {#if isChecked(item)}<Glyph name="check" size={16} />Checked with a speaker on {day.format(item.checked!.at)}{:else}Not checked with a speaker yet{/if}
              </p>
            {/if}
            <Write value={whole!.cue} label={step ? 'What happens' : 'Your reminder'} placeholder={step ? 'In a few words' : 'What this is, for you'} maxlength={200} onsave={writes(whole!.id, 'cue')} />
            <Write value={item.note} label="Note" placeholder="Anything worth remembering" lines={2} maxlength={5000} onsave={writes(item.id, 'note')} />
            {#if item.origin}
              <figure>
                <blockquote class="said" dir="auto">{item.origin.context}</blockquote>
                {#if story}<a class="btn small quiet" href={lessonPath(item.lessonId, undefined, { line: story.lineId, telling: story.itemId })} onclick={close}><CornerUpLeft />Go to {story.at === null ? 'this moment' : clock(story.at)} in the story</a>{/if}
              </figure>
            {/if}
            <section>
              <h3>Recordings</h3>
              <Takes {item} />
              <div class="add">
                <RecordDisc small target={{ lessonId: item.lessonId, itemId: item.id }} label={library.mainClip(item) ? 'Record another take' : 'Record'} />
                <ImportSound class="btn small on-raised" onsound={(sound, seconds) => library.addClip(item.id, sound, 'imported', seconds)} />
              </div>
              <SavedParts />
              {#if recorder.error}<p class="problem small" role="alert">{recorder.error}</p>{/if}
              {#if lesson?.level === 'stories' && !item.origin && library.mainClip(item)}<button class="btn small quiet story" onclick={() => { close(); void openAsTelling(item); }}><AudioLines />Open with transcript</button>{/if}
            </section>
            <button class="btn small quiet delete" onclick={remove}><Trash2 />Delete</button>
          </div>
        </div>
      {/key}
    {/snippet}
  </Sheet>
{/if}

<style>
  .item { display: grid; grid-template-columns: minmax(0, 9fr) minmax(0, 11fr); gap: 32px; align-items: start; }
  .side { position: sticky; top: 0; display: grid; gap: 12px; }
  .picture { aspect-ratio: 1; border-radius: 20px; }
  .picture :global(.face) { background: var(--sunken); }
  .under { display: flex; align-items: center; justify-content: space-between; }
  .fields { display: grid; gap: 18px; }
  .state { display: flex; gap: 7px; margin-top: -10px; color: var(--ink-2); }
  .state :global(svg) { margin-top: calc((1lh - 16px) / 2); }
  .checked { color: var(--teal); font-weight: 550; }
  figure { display: grid; gap: 6px; justify-items: start; padding: 16px 18px 10px; border-radius: 16px; background: var(--paper); }
  blockquote { margin: 0; font-size: 1.1875rem; font-weight: 400; line-height: 1.45; }
  figure .btn { margin-left: -13px; white-space: normal; text-align: left; }
  section { display: grid; gap: 10px; }
  .add { display: flex; align-items: center; gap: 16px; padding-top: 6px; }
  .add:has(:global(.on)) :global(.btn) { visibility: hidden; }
  .problem { font-weight: 550; }
  .story { justify-self: start; margin-left: -13px; white-space: normal; text-align: left; }
  .delete { justify-self: start; margin-left: -13px; color: var(--ink-2); }
  @media (max-width: 720px) {
    .item { grid-template-columns: minmax(0, 1fr); gap: 20px; }
    .side { position: static; }
    .picture { aspect-ratio: 4 / 3; }
  }
</style>
