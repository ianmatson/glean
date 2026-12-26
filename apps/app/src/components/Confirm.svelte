<script lang="ts">
  import { Trash2 } from '@lucide/svelte';

  let { label, question, onconfirm }: { label: string; question: string; onconfirm: () => void } = $props();
  let asking = $state(false);
</script>

{#if asking}
  <div class="row" role="group" aria-label={question}>
    <span>{question}</span>
    <button class="btn text solid" onclick={onconfirm}>Delete</button>
    <!-- svelte-ignore a11y_autofocus -->
    <button class="btn text" autofocus onclick={() => (asking = false)}>Keep</button>
  </div>
{:else}
  <button class="btn plain" onclick={() => (asking = true)}><Trash2 size={19} />{label}</button>
{/if}
