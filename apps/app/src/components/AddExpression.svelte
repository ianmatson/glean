<script lang="ts">
  import { Plus, Type, X } from '@lucide/svelte';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';

  let { lessonId, onTable = false, onadded }: { lessonId: string; onTable?: boolean; onadded?: (id: string) => void } = $props();
  let dialog: HTMLDialogElement;
  let cue = $state('');
  let expression = $state('');

  async function add(event: SubmitEvent) {
    event.preventDefault();
    const id = await attempt(() => library.addItem(lessonId, { cue, expression, onTable }));
    if (!id) return;
    cue = expression = '';
    dialog.close();
    onadded?.(id);
  }
</script>

<button class="btn" onclick={() => dialog.showModal()}><Type />Add an expression</button>

<dialog bind:this={dialog} aria-labelledby="expression-title">
  <form onsubmit={add}>
    <h2 id="expression-title">Add an expression</h2>
    <p class="soft">For things you can’t photograph, like a greeting.</p>
    <label class="field"><span>Your reminder</span><input bind:value={cue} maxlength="200" placeholder="Saying goodbye" required /><small>What it means to you. This shows on the card.</small></label>
    <label class="field"><span>How it’s said <span class="soft">(optional)</span></span><input class="words" bind:value={expression} maxlength="500" autocapitalize="off" autocomplete="off" spellcheck="false" /><small>Spell it any way that helps. You can leave this empty and record it later.</small></label>
    <div class="row"><button class="btn main"><Plus />Add it</button><button type="button" class="btn" onclick={() => dialog.close()}><X />Cancel</button></div>
  </form>
</dialog>

<style>
  dialog { width: min(500px, calc(100vw - 32px)); }
  form { display: grid; gap: 22px; padding: clamp(22px, 5vw, 36px); }
  .row { margin-top: 4px; }
  @media (max-width: 640px) { dialog { width: 100vw; } }
</style>
