<script lang="ts">
  import { ArrowLeft, ArrowRight, ImageUp, X } from '@lucide/svelte';
  import { preparePicture } from '../lib/files';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import { player } from '../lib/player.svelte';
  import { recorder } from '../lib/recorder.svelte';
  import type { Item } from '../lib/types';
  import Confirm from './Confirm.svelte';
  import FlagButton from './FlagButton.svelte';
  import Picture from './Picture.svelte';
  import Sounds from './Sounds.svelte';

  let { item, onclose }: { item: Item; onclose: () => void } = $props();
  let dialog: HTMLDialogElement;
  const siblings = $derived(library.itemsOf(item.lessonId));
  const place = $derived(siblings.findIndex((other) => other.id === item.id));

  $effect(() => dialog.showModal());

  const save = (key: 'cue' | 'expression' | 'note') => (event: Event & { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => {
    const { value } = event.currentTarget;
    void attempt(() => library.updateItem(item.id, () => ({ [key]: value.trim() })));
  };

  async function replace(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (file) await attempt(async () => library.setPicture(item.id, await preparePicture(file)));
  }

  function close() {
    player.stop();
    void recorder.stop();
    onclose();
  }
</script>

<dialog bind:this={dialog} onclose={close} aria-label="Edit {item.cue || 'this picture'}">
  <div class="bar">
    <div class="row">
      <button class="btn icon" aria-label="Move earlier" disabled={place <= 0} onclick={() => attempt(() => library.moveItem(item.id, -1))}><ArrowLeft /></button>
      <span>{place + 1} of {siblings.length}</span>
      <button class="btn icon" aria-label="Move later" disabled={place >= siblings.length - 1} onclick={() => attempt(() => library.moveItem(item.id, 1))}><ArrowRight /></button>
    </div>
    <button class="btn icon" aria-label="Close" onclick={() => dialog.close()}><X /></button>
  </div>
  {#key item.id}
    <div class="body">
      <div class="side">
        <div class="photo"><Picture {item} whole /></div>
        <label class="btn"><ImageUp />{item.image ? 'Change picture' : 'Add a picture'}<input class="hidden" type="file" accept="image/*" onchange={replace} /></label>
      </div>
      <div class="fields">
        <label class="field"><span>Your reminder</span><input value={item.cue} maxlength="200" placeholder="What this shows" onchange={save('cue')} /></label>
        <label class="field"><span>How it’s said</span><input class="words said" value={item.expression} maxlength="500" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="Spell it any way that helps" onchange={save('expression')} /></label>
        <label class="field"><span>Note</span><textarea maxlength="5000" value={item.note} onchange={save('note')}></textarea></label>
      </div>
      <section aria-label="Sound"><Sounds {item} /></section>
      <div class="end">
        <FlagButton {item} />
        <Confirm label="Delete" question="Delete this and its recordings?" onconfirm={() => { const { id } = item; dialog.close(); void attempt(() => library.deleteItem(id)); }} />
      </div>
    </div>
  {/key}
</dialog>

<style>
  .bar { position: sticky; top: 0; z-index: 2; display: flex; justify-content: space-between; align-items: center; padding: 10px clamp(16px, 3vw, 28px); background: var(--paper); border-bottom: 1px solid var(--ink); }
  .bar .row { gap: 12px; font-variant-numeric: tabular-nums; }
  .body { display: grid; grid-template-columns: 280px minmax(0, 1fr); gap: 28px clamp(20px, 4vw, 40px); padding: clamp(16px, 3vw, 28px); }
  .side { display: grid; gap: 14px; align-content: start; }
  .photo { container-type: inline-size; max-height: 340px; }
  .photo :global(.whole) { height: auto; max-height: 340px; }
  .photo :global(.text) { aspect-ratio: 1; }
  .fields { display: grid; gap: 20px; align-content: start; }
  .said { font-size: 1.6rem !important; font-weight: 500; letter-spacing: -0.02em !important; }
  section, .end { grid-column: 1 / -1; }
  section, .end { border-top: 1px solid var(--ink); padding-top: 18px; }
  .end { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; }
  @media (max-width: 640px) { .body { grid-template-columns: minmax(0, 1fr); } .side { grid-template-columns: 120px 1fr; align-items: center; } }
</style>
