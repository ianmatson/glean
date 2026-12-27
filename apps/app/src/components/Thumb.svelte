<script lang="ts">
  import { library } from '../lib/library.svelte';
  import type { Item } from '../lib/types';
  import Face from './Face.svelte';

  /** An item in a list, beside its words. Too small to set them again, so without a picture it's a quotation mark. */
  let { item, size = 72, keep = false }: { item: Item; size?: number; keep?: boolean } = $props();
</script>

<span class="thumb" style:--size="{size}px">
  {#if library.pictureOf(item)}<Face {item} {keep} />{:else}<span class="quote said" aria-hidden="true">“</span>{/if}
</span>

<style>
  .thumb { display: block; flex: none; width: var(--size); height: var(--size); border-radius: calc(var(--size) / 5); overflow: hidden; background: var(--sunken); transition: scale 0.14s ease-out; }
  .quote { display: block; color: #a0967f; font-size: calc(var(--size) * 1.06); line-height: 1.32; text-align: center; }
</style>
