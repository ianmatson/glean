<script lang="ts">
  import { attempt } from '../lib/notice.svelte';
  import type { Entry } from '../lib/paste';
  import Sheet from './Sheet.svelte';

  /** For what can't be photographed. Stays open, because there's usually another. */
  let { title, cueLabel = 'Your reminder', cuePlaceholder = 'When someone hands you something', onadd, onclose }: { title: string; cueLabel?: string; cuePlaceholder?: string; onadd: (entry: Entry) => Promise<unknown>; onclose: () => void } = $props();
  let cue = $state('');
  let expression = $state('');
  let added = $state(0);
  let first = $state<HTMLInputElement>();

  async function add(event: SubmitEvent) {
    event.preventDefault();
    if (!cue.trim() && !expression.trim()) return first?.focus();
    await attempt(async () => {
      await onadd({ cue, expression });
      added++;
      cue = expression = '';
    });
    first?.focus();
  }
</script>

<Sheet {title} {onclose}>
  <form id="word" onsubmit={add}>
    <!-- svelte-ignore a11y_autofocus -->
    <label class="field"><span>{cueLabel}</span><input bind:this={first} bind:value={cue} maxlength="200" autocomplete="off" autofocus placeholder={cuePlaceholder} dir="auto" /></label>
    <label class="field"><span>What the speaker says <span class="soft">if you know it</span></span><input class="said" bind:value={expression} maxlength="500" autocomplete="off" autocapitalize="off" spellcheck="false" dir="auto" /></label>
    <p class="soft small" role="status">{added ? `${added} added. Add another, or close.` : ''}</p>
  </form>
  {#snippet foot()}<button class="btn primary" form="word">Add</button>{/snippet}
</Sheet>

<style>
  form { display: grid; gap: 16px; }
  .field .soft { font-weight: 400; }
  input.said { font-size: 1.375rem !important; }
</style>
