<script lang="ts">
  import { SAYS, standing } from '../lib/standing';

  /** For someone whose library is on another device, on one that has nothing yet. */
  const now = $derived(standing());
  const says = $derived(now === 'pending' || now === 'syncing' ? 'Syncing your library…' : now === 'synced' ? 'No synced lessons yet.' : `${SAYS[now].title}.`);
</script>

<p class="soft" data-sync={now}>{#if now === 'off'}Already have lessons? <a href="#/settings">Sync them in Settings</a>{:else}{says} <a href="#/settings">Sync settings</a>{/if}</p>

<style>
  /* Taller to a finger than to the eye. */
  a { padding-block: 10px; }
</style>
