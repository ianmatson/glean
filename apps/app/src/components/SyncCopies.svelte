<script lang="ts">
  import { sync } from '../lib/sync.svelte';

  /** Says that a lesson is there twice, and why, until someone has seen it. */
  const count = $derived(sync.conflicts);
</script>

{#if count}
  <section class="rise" aria-labelledby="copies">
    <div>
      <h2 id="copies">{count === 1 ? 'A lesson was' : `${count.toLocaleString()} lessons were`} changed on two devices</h2>
      <p>Glean kept both versions. Look for “conflict copy” in the title to compare them.</p>
    </div>
    <button class="btn on-raised" onclick={() => sync.dismissConflicts()}>OK</button>
  </section>
{/if}

<style>
  section { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px 24px; padding: 22px 24px 22px 28px; border-radius: 28px; background: var(--raised); }
  div { flex: 1 1 18em; }
  p { max-width: 62ch; color: var(--ink-2); }
</style>
