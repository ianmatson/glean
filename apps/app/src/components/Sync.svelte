<script lang="ts">
  import { account } from '../lib/account.svelte';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import { SAYS, standing, when } from '../lib/standing';
  import { sync } from '../lib/sync.svelte';
  import CloudStorage from './CloudStorage.svelte';
  import SyncSheet from './SyncSheet.svelte';

  /** Whether this device keeps the same library as the others, and what to do if it can't. */
  let reading = $state(false);
  let button = $state<HTMLButtonElement>();
  const now = $derived(standing());
  const stuck = $derived(now === 'error' || now === 'full' || now === 'deviceFull');
  const none = $derived(!library.languages.some((language) => !language.sample));
  /** Someone who expected to find their lessons here needs to know why there aren't any. */
  const detail = $derived(
    none && now === 'off' ? 'Turn on sync to download lessons from your account.'
    : none && now === 'synced' ? 'No lessons to download. Check that sync is on where you created them.'
    : now === 'syncing' && sync.lastSync === null ? 'Keep Glean open until the first sync finishes.'
    : SAYS[now].detail,
  );

  /** One button that does whatever comes next, so it's still there, and still in focus, once that's done. */
  function go() {
    if (now === 'off') reading = true;
    else if (now === 'paused') void attempt(() => sync.enable());
    else if (now === 'signin') void attempt(() => account.check());
    else if (now !== 'syncing') void attempt(() => sync.now());
  }
  async function pause() {
    await attempt(() => sync.pause());
    button?.focus();
  }
</script>

<div class="line">
  <p role="status" aria-label="Sync" data-state={now}><b>{SAYS[now].title}</b>{#if detail}<span class="soft">{detail}</span>{/if}</p>
  {#if sync.lastSync !== null}<p class="soft">Last synced {when(sync.lastSync)}</p>{/if}
  {#if now === 'syncing' && sync.progress?.total}
    {const { done, total } = $derived(sync.progress)}
    <div class="far" role="progressbar" aria-label="Syncing" aria-valuemax={total} aria-valuenow={done}><span class="track"><span style:scale="{done / total} 1"></span></span><span class="soft small nums">{done.toLocaleString()} of {total.toLocaleString()}</span></div>
  {/if}
</div>
<div class="row">
  <button bind:this={button} class={['btn', now === 'off' ? 'primary' : 'on-raised']} aria-disabled={now === 'syncing'} onclick={go}>{now === 'off' ? 'Turn on sync' : now === 'paused' ? 'Resume sync' : now === 'signin' ? 'Sign in' : stuck ? 'Try again' : 'Sync now'}</button>
  {#if sync.enabled}<button class="btn quiet" onclick={pause}>Pause</button><button class="btn quiet" onclick={() => (reading = true)}>How sync works</button>{/if}
</div>

<CloudStorage />

{#if reading}<SyncSheet onclose={() => (reading = false)} />{/if}

<style>
  .line { line-height: 1.4; }
  .line > p > * { display: block; }
  .far { display: flex; align-items: center; gap: 14px; padding-top: 12px; }
  .track { flex: 1; height: 5px; border-radius: 3px; background: rgb(28 26 24 / 0.14); overflow: hidden; }
  .track span { display: block; height: 100%; background: var(--ink); transform-origin: left; transition: scale 0.42s var(--settle); }
  .row { display: flex; flex-wrap: wrap; gap: 8px; }
  @media (max-width: 480px) { .row .btn { white-space: normal; } }
  @media (forced-colors: active) { .track { forced-color-adjust: none; background: GrayText; } .track span { background: Highlight; } }
</style>
