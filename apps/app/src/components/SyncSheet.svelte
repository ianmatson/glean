<script lang="ts">
  import { many } from '../lib/before';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import { sync } from '../lib/sync.svelte';
  import Sheet from './Sheet.svelte';

  /** What sync does with someone's recordings, said before it does any of it. Once it's on, it can be read again. */
  let { onclose }: { onclose: () => void } = $props();
  const on = sync.enabled; // as it was when this opened, so nothing changes on its way out
  let offline = $state(!navigator.onLine);

  const lessons = $derived(library.lessons.filter((lesson) => !lesson.sample).length);
  const recordings = $derived(library.clips.filter((clip) => clip.source !== 'sample').length);
  /** How much is about to be copied, for someone who may have forgotten what's here. */
  const here = $derived([lessons && many(lessons, 'lesson'), recordings && many(recordings, 'recording')].filter(Boolean).join(' and '));

  const FACTS = [
    ['What syncs', 'All lessons, including photos, audio, text, speaker checks and practice history. Unfinished recordings and preferences stay on this device.'],
    ['Changes', 'Edits and deletions sync while Glean is open. If edits conflict, Glean keeps both versions. Keep a separate backup.'],
    ['Privacy', 'Sync isn’t end-to-end encrypted. Glean’s operators can access your files. We don’t publish your recordings or use them to train models.'],
    ['Permission', 'Use a device you trust. Ask the speaker before storing their recordings online.'],
    ['Pausing', 'Pausing sync on this device leaves your cloud copy in place.'],
  ] as const;
</script>

<svelte:window ononline={() => (offline = false)} onoffline={() => (offline = true)} />

{#snippet foot(close: () => void)}
  <button class="btn quiet" onclick={close}>Not now</button>
  <button class="btn primary" onclick={() => { close(); void attempt(() => sync.enable()); }}>Turn on sync</button>
{/snippet}

<Sheet title={on ? 'How sync works' : 'Turn on sync?'} {onclose} foot={on ? undefined : foot}>
  <div class="body">
    {#if !on}
      <p>{#if here}Glean will upload <b>{here}</b> and download any lessons in your account.{:else}Glean will download your library and upload any lessons you add here.{/if}</p>
      {#if offline}<p class="aside">You’re offline. Sync starts when you reconnect.</p>{/if}
    {/if}
    <dl>{#each FACTS as [about, fact] (about)}<div><dt>{about}</dt><dd>{fact}</dd></div>{/each}</dl>
  </div>
</Sheet>

<style>
  .body { display: grid; gap: 18px; }
  b { font-weight: 550; }
  .aside { padding: 14px 18px; border-radius: 16px; background: var(--paper); }
  dl { display: grid; gap: 14px; font-size: 0.9375rem; line-height: 1.45; }
  dl > div { display: grid; grid-template-columns: 8.4em minmax(0, 1fr); gap: 0 16px; }
  dt { font-weight: 550; }
  dd { color: var(--ink-2); text-wrap: pretty; }
  @media (max-width: 480px) { dl > div { grid-template-columns: minmax(0, 1fr); } }
</style>
