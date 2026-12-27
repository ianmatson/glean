<script lang="ts">
  import { clock } from '../lib/files';
  import { library } from '../lib/library.svelte';
  import { attempt, notice } from '../lib/notice.svelte';
  import { recorder } from '../lib/recorder.svelte';
  import { lessonPath, router } from '../lib/route.svelte';
  import { storageCopy } from '../lib/storage-copy';

  /** Offers back a recording that was cut off: a crash, a flat battery, a full disk. */
  const draft = $derived(recorder.rescued);
  const lesson = $derived(draft && library.lesson(draft.lessonId));
  const day = new Intl.DateTimeFormat(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' });

  let saving = $state(false);
  /** A copy as a file, for when it can't be kept here. It's still offered afterwards. */
  async function download() {
    saving = true;
    await attempt(() => recorder.saveRescuedAudio());
    saving = false;
  }

  const keep = () => attempt(async () => {
    const to = lesson?.id; // gone from here as soon as it's kept
    await recorder.keepRescued();
    notice.show('The recording is safe.');
    if (to) router.go(lessonPath(to));
  });
</script>

{#if draft && !recorder.busy}{#key draft.id}
  <section class="rise" aria-labelledby="rescue">
    <div>
      <h2 id="rescue">A recording was cut off before it was saved</h2>
      <p>{clock(draft.seconds)} from {day.format(draft.at)}{#if lesson}, in {lesson.title}{/if}.</p>
    </div>
    <div class="do"><button class="btn primary" onclick={keep}>Keep it</button><button class="btn on-raised" disabled={saving} onclick={download}>{storageCopy.exportRecording}</button><button class="btn quiet" onclick={() => attempt(() => recorder.dropRescued())}>Discard</button></div>
  </section>
{/key}{/if}

<style>
  section { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px 24px; padding: 22px 24px 22px 28px; border-radius: 28px; background: var(--raised); }
  p { color: var(--ink-2); }
  .do { display: flex; flex-wrap: wrap; gap: 6px; }
  @media (max-width: 480px) { .do { width: 100%; } .do .btn { flex: 1 1 auto; padding-inline: 14px; } .do .primary { flex-basis: 100%; } }
</style>
