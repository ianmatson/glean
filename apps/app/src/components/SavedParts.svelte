<script lang="ts">
  import { recorder } from '../lib/recorder.svelte';
  import { storageCopy } from '../lib/storage-copy';

  /** A long take is kept in parts, by itself. Whoever is recording only needs to know that it's safe and still going. */
  const parts = $derived(recorder.busy ? recorder.savedParts : 0);
</script>

<p class="soft small" role="status">{#if parts}{storageCopy.continuing} <span class="nums">{storageCopy.partSaved(parts)}</span>{/if}</p>

<style>
  p:empty { display: none; }
</style>
