<script lang="ts">
  import { clock } from '../lib/files';
  import { library } from '../lib/library.svelte';
  import { attempt, notice } from '../lib/notice.svelte';
  import { recorder } from '../lib/recorder.svelte';
  import { lessonPath, router } from '../lib/route.svelte';

  /** Offers back a recording that was cut off: a crash, a flat battery, a full disk. */
  const draft = $derived(recorder.rescued);
  const lesson = $derived(draft && library.lesson(draft.lessonId));
  const day = new Intl.DateTimeFormat(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' });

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
    <div class="do"><button class="btn primary" onclick={keep}>Keep it</button><button class="btn quiet" onclick={() => attempt(() => recorder.dropRescued())}>Discard</button></div>
  </section>
{/key}{/if}

<style>
  section { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px 24px; padding: 22px 24px 22px 28px; border-radius: 28px; background: var(--raised); }
  p { color: var(--ink-2); }
  .do { display: flex; gap: 6px; }
</style>
