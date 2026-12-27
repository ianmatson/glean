<script lang="ts">
  import { ImagePlus } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import type { ClassValue } from 'svelte/elements';
  import { takeIn } from '../lib/files';
  import { attempt, notice } from '../lib/notice.svelte';

  /** Takes any number of pictures at once, and shows how far along it is. */
  let { onpicture, label = 'Add pictures', class: name = 'btn', many = true, children, before }: {
    onpicture: (picture: Blob, cue: string) => Promise<unknown>; label?: string; class?: ClassValue; many?: boolean; children?: Snippet;
    /** Runs once, before the first one is added. */
    before?: () => Promise<unknown>;
  } = $props();
  let done = $state(0);
  let total = $state(0);

  export async function take(list: FileList | null) {
    const files = [...(list ?? [])].filter((file) => !file.type || file.type.startsWith('image/'));
    if (!files.length || total) return;
    total = files.length;
    done = 0;
    await attempt(async () => {
      await before?.();
      const problem = await takeIn(files, onpicture, (count) => (done = count));
      if (problem) notice.show(problem);
    });
    total = 0;
  }
</script>

<label class={name} aria-busy={total > 0}>
  {#if children}{@render children()}{:else}<ImagePlus /><span>{total > 1 ? `Adding ${Math.min(done + 1, total)} of ${total}` : total ? 'Adding…' : label}</span>{/if}
  <input type="file" class="hidden" accept="image/*" multiple={many} disabled={total > 0} aria-label={label} onchange={(event) => { const input = event.currentTarget; void take(input.files).then(() => (input.value = '')); }} />
</label>

<style>
  label { position: relative; }
  label:has(:focus-visible) { outline: 3px solid var(--ink); outline-offset: 3px; }
</style>
