<script lang="ts">
  import Disc from './Disc.svelte';
  import { photograph, PICTURES, type PictureId } from './pictures';
  import { voice } from './voice.svelte';
  import Word from './Word.svelte';

  let { id, place, sizes, heard, action = 'Hear the word for', onpress }: {
    id: PictureId;
    /** Where this one is on the page, so only it lights up when it speaks. */
    place: string;
    sizes: string;
    heard: boolean;
    /** What pressing it does, read out before its name. */
    action?: string;
    onpress: () => void;
  } = $props();
</script>

<!-- A picture on a field of its own color. Press it to hear the word. -->
<button type="button" class={['picture', { playing: voice.at === place }]} data-picture={id} onclick={onpress}>
  <span class="sr">{action} {PICTURES[id].name}</span>
  <span class="field"><img {...photograph(id)} {sizes} alt="" loading="lazy" decoding="async" /></span>
  <span class="label"><Word word={PICTURES[id].word} {heard} /></span>
  <Disc on={voice.at === place} />
</button>

<!-- Wherever it goes, its parent is a size container: lengths here are parts of that frame. -->
<style>
  .picture {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
    color: var(--on-field);
  }
  .field {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: inherit;
    background: var(--field);
  }

  /* As tall as its frame, but never so wide that the object or its shadow is cut off.
     Its edges melt into the field. */
  img {
    --melt: transparent, #000 8% 92%, transparent;
    position: absolute;
    top: 50%;
    left: 50%;
    width: min(100cqh, 122cqw);
    max-width: none;
    height: auto;
    mask: linear-gradient(90deg, var(--melt)) intersect, linear-gradient(var(--melt));
    translate: -50% -50%;
    transition: scale var(--travel);
  }

  .label {
    position: absolute;
    top: 24px;
    left: 28px;
    font-size: 32px;
    line-height: 1;
  }
  :where(.picture) > :global(.disc) {
    position: absolute;
    bottom: 24px;
    left: 24px;
    width: 56px;
  }

  .picture:active img { scale: 0.985; transition: scale var(--press); }
  @media (hover: hover) {
    .picture:hover img { scale: 1.025; }
    .picture:hover:active img { scale: 1; }
  }
</style>
