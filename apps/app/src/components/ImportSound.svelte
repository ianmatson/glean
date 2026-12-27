<script lang="ts">
  import { Upload } from '@lucide/svelte';
  import { inspectSound, soundType } from '../lib/files';
  import { attempt } from '../lib/notice.svelte';

  /** Brings in a sound file someone already has. */
  let { onsound, label = 'Import a sound', class: name = 'btn small', bare = false }: { onsound: (sound: Blob, seconds: number | null, name: string) => Promise<unknown>; label?: string; class?: string; bare?: boolean } = $props();
  let busy = $state(false);

  async function take(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    busy = true;
    await attempt(async () => {
      const sound = new Blob([file], { type: soundType(file) });
      await onsound(sound, await inspectSound(sound), file.name.replace(/\.[^.]+$/, ''));
    });
    busy = false;
  }
</script>

<label class={name} aria-busy={busy} title={bare ? label : undefined}>
  <Upload />{#if bare}<span class="hidden">{label}</span>{:else}<span>{busy ? 'Importing…' : label}</span>{/if}
  <input type="file" class="hidden" accept="audio/*,video/mp4,video/webm,.m4a,.mp3,.wav,.ogg,.opus,.flac,.aac" disabled={busy} onchange={(event) => take(event.currentTarget)} />
</label>

<style>
  label { position: relative; }
</style>
