<script lang="ts">
  import { Download } from '@lucide/svelte';
  import { account } from '../lib/account.svelte';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import { prefs } from '../lib/prefs.svelte';
  import { recorder } from '../lib/recorder.svelte';
  import { sampleChanges } from '../lib/sample';
  import { saveBackup } from '../lib/save';
  import type { Item } from '../lib/types';
  import Sheet from './Sheet.svelte';

  /** What signing out does, said before it's done. */
  let { onclose }: { onclose: () => void } = $props();
  let saving = $state(false);
  let saved = $state('');
  let offline = $state(!navigator.onLine);
  const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });
  /** What someone has put into a word. How practice went isn't part of it. */
  const written = ({ cue, expression, note, flagged, image, checked = null }: Item) => JSON.stringify([cue, expression, note, flagged, image, checked]);
  const supplied = new Map(sampleChanges().flatMap((change) => (change.store === 'items' && 'put' in change ? [[change.put.id, written(change.put)]] : [])));
  /** Anything of their own: a language, with lessons or not yet, or something added to the sample. */
  const own = $derived(
    [...library.languages, ...library.lessons].some(({ sample }) => !sample) ||
    library.clips.some(({ source }) => source !== 'sample') ||
    library.items.some((item) => supplied.get(item.id) !== written(item)),
  );
  /** One that couldn't be written down is only in this tab's memory. */
  const loose = $derived(!!recorder.rescued?.sound);

  async function save() {
    if (saving) return;
    saving = true;
    await attempt(async () => (saved = await saveBackup()));
    saving = false;
  }
</script>

<svelte:window ononline={() => (offline = false)} onoffline={() => (offline = true)} />

<Sheet title="Sign out?" {onclose}>
  <div class="body">
    <p>Your library stays on this device. Sign in {#if account.email}as <b>{account.email}</b>{:else}with the same email{/if} to open it again.</p>
    {#if loose}<p class="aside" role="alert">A recording hasn’t been saved yet. Go to your lessons and keep it, or it will be lost.</p>{/if}
    {#if offline}<p class="aside">You’re offline. You can sign out now, but signing in again needs a connection.</p>{/if}
    {#if own}
      <div class="aside backup">
        <p role="status">{#if saved}<b>Backup saved.</b> <span class="soft">Keep {saved} somewhere other than this device.</span>{:else}<b>{prefs.current.saved ? `Last backup ${day.format(prefs.current.saved)}` : 'Never backed up'}</b> <span class="soft">Your account doesn’t hold a copy of your lessons.</span>{/if}</p>
        {#if !saved}<button class="btn small" disabled={saving} onclick={save}><Download />{saving ? 'Saving…' : 'Save a backup'}</button>{/if}
      </div>
    {/if}
  </div>
  {#snippet foot(close)}
    <button class="btn quiet" onclick={close}>Stay signed in</button>
    <button class="btn primary" disabled={loose || saving} onclick={() => attempt(() => account.signOut())}>Sign out</button>
  {/snippet}
</Sheet>

<style>
  .body { display: grid; gap: 14px; }
  b { font-weight: 550; overflow-wrap: anywhere; }
  .aside { padding: 14px 18px; border-radius: 16px; background: var(--paper); }
  .backup { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 20px; }
  .backup p { flex: 1 1 15em; }
  .backup .soft { display: block; font-size: 0.9375rem; line-height: 1.4; }
</style>
