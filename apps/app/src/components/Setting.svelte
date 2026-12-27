<script lang="ts">
  import { X } from '@lucide/svelte';
  import { library } from '../lib/library.svelte';
  import { photoKey } from '../lib/media';
  import { attempt, discard } from '../lib/notice.svelte';
  import type { Lesson } from '../lib/types';
  import AddPictures from './AddPictures.svelte';
  import Photo from './Photo.svelte';
  import Write from './Write.svelte';

  /** Where something happens, or what a story is about: a few words and any pictures that help. */
  let { lesson, label, placeholder, speaker = false }: { lesson: Lesson; label: string; placeholder: string; speaker?: boolean } = $props();
  const photos = $derived(lesson.photos ?? []);
  const save = (field: 'about' | 'speaker') => (value: string) => void attempt(() => library.updateLesson(lesson.id, () => ({ [field]: value })));
</script>

<section class={{ pictured: photos.length }} aria-label={label}>
  {#if photos.length}
    <ul class={{ one: photos.length === 1 }}>
      {#each photos as photo, index (photoKey(photo))}
        <li data-keep={photoKey(photo)}><Photo media={photo} alt="{lesson.title}, picture {index + 1}" size="whole" /><button class="round small" aria-label="Remove picture {index + 1}" onclick={() => discard('The picture was removed.', () => library.removePhoto(lesson.id, index))}><X /></button></li>
      {/each}
    </ul>
  {/if}
  <div class="about">
    {#key lesson.id}
      {#if speaker}<div class="by"><Write value={lesson.speaker ?? ''} label="Told by" placeholder="Nickname or initials" maxlength={100} onsave={save('speaker')} /></div>{/if}
      <Write value={lesson.about ?? ''} {label} {placeholder} lines={2} maxlength={2000} onsave={save('about')} />
    {/key}
    <AddPictures class="btn small quiet" label={photos.length ? 'Add another picture' : 'Add a picture'} onpicture={(picture) => library.addPhoto(lesson.id, picture)} />
  </div>
</section>

<style>
  section { display: grid; gap: 20px 32px; align-items: center; }
  .pictured { grid-template-columns: minmax(0, 7fr) minmax(0, 5fr); }
  ul { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(62%, 1fr); gap: 10px; border-radius: 24px; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; }
  .one { grid-auto-columns: 100%; }
  li { position: relative; aspect-ratio: 16 / 10; border-radius: 24px; overflow: hidden; background: var(--sunken); scroll-snap-align: start; }
  li button { position: absolute; right: 12px; top: 12px; background: var(--raised); }
  .about { display: grid; gap: 14px; justify-items: start; }
  .about > :global(.field) { width: 100%; }
  .by { width: min(100%, 340px); }
  .about > :global(.btn) { margin-left: -12px; }
  @media (hover: hover) { li button:hover:not(:disabled) { background: var(--paper); } }
  @media (max-width: 760px) { .pictured { grid-template-columns: minmax(0, 1fr); } }
</style>
