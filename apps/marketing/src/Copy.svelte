<script lang="ts">
  import { onDestroy } from 'svelte';
  import { guide } from '../../../packages/connection-guide/copy';

  /** Copies what is written in `from`. Where copying isn't allowed, it is selected instead. */
  let { from, label }: { from: HTMLElement | undefined; label: string } = $props();
  let result = $state<'copied' | 'failed' | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(timer));

  async function copy() {
    clearTimeout(timer);
    result = null;
    try {
      await navigator.clipboard.writeText(from!.textContent!);
      result = 'copied';
    } catch {
      getSelection()?.selectAllChildren(from!);
      result = 'failed';
    }
    clearTimeout(timer);
    timer = setTimeout(() => (result = null), result === 'failed' ? 6000 : 2400);
  }
</script>

<!-- Both labels hold their place, so the button never changes size. -->
<button type="button" class="pill" onclick={copy}>
  <span class={{ off: result === 'copied' }}>{label}</span>
  <span class={{ off: result !== 'copied' }}>{guide.copied}</span>
</button>
<p class={result === 'failed' ? 'notice shown' : 'sr'} role="status">{result === 'copied' ? guide.copied : result === 'failed' ? guide.copyFailed : ''}</p>

<style>
  .pill { display: inline-grid; flex: none; }
  .pill span { grid-area: 1 / 1; text-align: center; }
  .off { visibility: hidden; }
  /* It needs a script. The text beside it can be selected by hand. */
  @media (scripting: none) { .pill { display: none; } }
</style>
