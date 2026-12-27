<script lang="ts">
  import { SAYS, standing } from '../lib/standing';

  /** On a device that has nothing yet: whether lessons are on their way, and how to stop that before any are made here. */
  const now = $derived(standing());
  const says = $derived(now === 'pending' || now === 'syncing' ? 'Syncing your library…' : now === 'synced' ? 'No synced lessons yet.' : `${SAYS[now].title}.`);
  const can = $derived(now === 'pending' || now === 'syncing' || now === 'synced' || now === 'offline');
</script>

<p class="soft" data-sync={now}>{#if now === 'off'}Already have lessons? <a href="#/settings">Sync them in Settings</a>{:else}{says} <a href="#/settings">{can ? 'Pause sync in Settings' : 'Sync settings'}</a>{/if}</p>

<style>
  /* Taller to a finger than to the eye. */
  a { padding-block: 10px; }
</style>
