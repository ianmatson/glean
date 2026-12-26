<script lang="ts">
  import { Check, FileAudio, Trash2 } from '@lucide/svelte';
  import { clock, inspectSound, soundType } from '../lib/files';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import { recorder } from '../lib/recorder.svelte';
  import type { Clip, Item } from '../lib/types';
  import Dial from './Dial.svelte';
  import RecordDial from './RecordDial.svelte';

  let { item }: { item: Item } = $props();
  const clips = $derived(library.clipsOf(item.id));
  const main = $derived(library.mainClip(item));
  const mine = $derived(recorder.itemId === item.id);
  const recording = $derived(mine && recorder.phase === 'recording');
  const asking = $derived(mine && recorder.phase === 'asking');
  const names = { recorded: 'Recording', imported: 'Imported sound', sample: 'Sample recording' };
  let removing = $state<string | null>(null);

  async function importSound(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await attempt(async () => {
      const seconds = await inspectSound(file);
      await library.addClip(item.id, new Blob([file], { type: soundType(file) }), 'imported', seconds);
    });
  }

  const describe = (clip: Clip) =>
    clip.source === 'sample' ? 'Lingua Libre' : [new Date(clip.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), clip.seconds && clock(clip.seconds)].filter(Boolean).join(', ');
</script>

<div class="sounds">
  <div class="capture">
    <RecordDial itemId={item.id} />
    <div class="status">
      {#if recording}<b class="big time" role="timer">{clock(recorder.seconds)}</b><span>Recording. Tap to stop and keep it.</span>
      {:else if asking}<b class="big">Waiting for the microphone</b><span class="soft">Your browser may be asking for permission.</span>
      {:else}<b class="big">{clips.length ? 'Record another take' : 'Record'}</b><span class="soft">Ask before you record someone’s voice.</span>{/if}
      {#if !recording && !asking}<label class="btn"><FileAudio />Import a sound<input class="hidden" type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.opus,.webm" onchange={importSound} /></label>{/if}
    </div>
  </div>
  {#if !recorder.supported}<p class="problem">This browser can’t record here. You can still import a sound file.</p>{/if}
  {#if mine && recorder.error}<p class="problem" role="alert">{recorder.error}</p>{/if}

  {#if clips.length}
    <ul>
      {#each clips as clip (clip.id)}
        <li>
          <Dial {clip} name={names[clip.source]} />
          <div class="about"><b>{names[clip.source]}</b><span class="soft">{describe(clip)}</span></div>
          {#if removing === clip.id}
            <button class="btn text solid" onclick={() => attempt(() => library.deleteClip(clip.id))}>Delete</button>
            <button class="btn text" onclick={() => (removing = null)}>Keep</button>
          {:else}
            {#if clips.length > 1}
              {#if main?.id === clip.id}<span class="used"><Check size={18} strokeWidth={2.5} />In review</span>
              {:else}<button class="btn plain" onclick={() => attempt(() => library.updateItem(item.id, () => ({ mainClipId: clip.id })))}>Use this</button>{/if}
            {/if}
            <button class="btn plain icon" aria-label="Delete {names[clip.source].toLowerCase()}" onclick={() => (removing = clip.id)}><Trash2 /></button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .sounds { display: grid; gap: 16px; }
  .capture { display: flex; align-items: center; gap: clamp(14px, 3vw, 28px); --dial: clamp(148px, 40%, 208px); }
  .status { flex: 1; display: grid; gap: 4px; justify-items: start; }
  .status .btn { margin-top: 10px; }
  .big { font-size: 1.375rem; font-weight: 500; line-height: 1.15; letter-spacing: -0.02em; }
  .time { font-size: 2.6rem; font-variant-numeric: tabular-nums; letter-spacing: -0.04em; }
  .problem { padding: 12px 0; border-block: 1.5px solid var(--record); }
  li { display: flex; align-items: center; gap: 12px; min-height: 84px; border-top: 1px solid var(--hair); }
  .about { flex: 1; display: grid; line-height: 1.35; }
  .about span { font-size: 0.9375rem; }
  .used { display: inline-flex; align-items: center; gap: 6px; font-weight: 500; white-space: nowrap; }
  li .plain:not(.icon) { text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 0.22em; }
  @media (max-width: 480px) { li { gap: 8px; } }
</style>
