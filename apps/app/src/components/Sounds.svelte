<script lang="ts">
  import { Check, FileAudio, Mic, Square, Trash2, X } from '@lucide/svelte';
  import { clock, inspectSound, soundType } from '../lib/files';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import { recorder } from '../lib/recorder.svelte';
  import type { Clip, Item } from '../lib/types';
  import PlayButton from './PlayButton.svelte';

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
    <button
      class={['record', { recording }]} disabled={recorder.phase === 'saving' || !recorder.supported} style:--loud={recording ? recorder.loudness : 0}
      aria-label={recording ? 'Stop and keep' : asking ? 'Cancel' : 'Record'} onclick={() => (recording || asking ? recorder.stop() : recorder.start(item.id))}
    >
      {#if recording}<Square size={30} fill="currentColor" />{:else if asking}<X size={34} />{:else}<Mic size={34} />{/if}
    </button>
    <div class="status">
      {#if recording}<b class="time" role="timer">{clock(recorder.seconds)}</b><span>Recording. Tap to stop and keep it.</span>
      {:else if asking}<b>Waiting for the microphone</b><span class="soft">Your browser may be asking for permission.</span>
      {:else}<b>{clips.length ? 'Record another take' : 'Record'}</b><span class="soft">Ask before you record someone’s voice.</span>{/if}
    </div>
    <label class="btn"><FileAudio size={20} />Import a sound<input class="hidden" type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.opus,.webm" onchange={importSound} /></label>
  </div>
  {#if !recorder.supported}<p class="problem">This browser can’t record here. You can still import a sound file.</p>{/if}
  {#if mine && recorder.error}<p class="problem" role="alert">{recorder.error}</p>{/if}

  {#if clips.length}
    <ul>
      {#each clips as clip (clip.id)}
        <li>
          <PlayButton {clip} label="" name={names[clip.source]} />
          <div class="about"><b>{names[clip.source]}</b><span class="soft">{describe(clip)}</span></div>
          {#if removing === clip.id}
            <button class="btn" onclick={() => attempt(() => library.deleteClip(clip.id))}>Delete</button>
            <button class="btn plain" onclick={() => (removing = null)}>Keep</button>
          {:else}
            {#if clips.length > 1}
              {#if main?.id === clip.id}<span class="used"><Check size={17} strokeWidth={3} />In review</span>
              {:else}<button class="btn plain" onclick={() => attempt(() => library.updateItem(item.id, () => ({ mainClipId: clip.id })))}>Use this</button>{/if}
            {/if}
            <button class="btn plain icon" aria-label="Delete {names[clip.source].toLowerCase()}" onclick={() => (removing = clip.id)}><Trash2 size={19} /></button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .sounds { display: grid; gap: 14px; }
  .capture { display: flex; flex-wrap: wrap; align-items: center; gap: 14px 18px; }
  .record { flex: none; display: grid; place-content: center; width: 84px; height: 84px; border: 0; border-radius: 50%; background: var(--record); color: #fff; box-shadow: 0 0 0 calc(5px + var(--loud) * 9px) rgb(211 48 26 / 0.25); transition: box-shadow 0.09s linear; }
  .record:focus-visible { outline-color: var(--leaf); outline-offset: 8px; }
  .status { flex: 1 1 170px; display: grid; }
  .time { font-size: 1.5rem; font-variant-numeric: tabular-nums; color: var(--record); }
  .problem { padding: 12px 14px; border-radius: var(--radius); background: #fde7e2; color: #7c1c0e; }
  li { display: flex; align-items: center; gap: 10px; padding-block: 8px; border-top: 1px solid var(--lilac-line); }
  .about { flex: 1; display: grid; line-height: 1.35; }
  .about span { font-size: 0.9375rem; }
  @media (max-width: 480px) { li { gap: 6px; } li .plain:not(.icon), .used { padding-inline: 4px; } }
  .used { display: inline-flex; align-items: center; gap: 5px; padding-inline: 8px; font-weight: 650; white-space: nowrap; }
</style>
