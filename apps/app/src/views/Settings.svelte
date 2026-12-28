<script lang="ts">
  import { Download, Upload } from '@lucide/svelte';
  import { guide, providers } from '../../../../packages/connection-guide/copy';
  import { size } from '../components/CloudStorage.svelte';
  import Pick from '../components/Pick.svelte';
  import SignOut from '../components/SignOut.svelte';
  import Stepper from '../components/Stepper.svelte';
  import Switch from '../components/Switch.svelte';
  import Sync from '../components/Sync.svelte';
  import { account } from '../lib/account.svelte';
  import { restoreBackup } from '../lib/backup';
  import { describe, many } from '../lib/before';
  import { currentLanguage, languagesInOrder } from '../lib/current.svelte';
  import { immerseCopy } from '../lib/immerse-copy';
  import { library } from '../lib/library.svelte';
  import { attempt, discard } from '../lib/notice.svelte';
  import { offline } from '../lib/offline.svelte';
  import { prefs, RATES } from '../lib/prefs.svelte';
  import { path } from '../lib/route.svelte';
  import { saveBackup } from '../lib/save';
  import { storageCopy } from '../lib/storage-copy';
  import { SAMPLE_LANGUAGE, SAMPLE_LESSONS } from '../lib/sample';

  let busy = $state<'' | 'saving' | 'restoring'>('');
  let result = $state('');
  let used = $state('');
  let leaving = $state(false);
  const unclaimed = account.unclaimed().catch(() => null);
  const own = $derived(library.lessons.filter((lesson) => !lesson.sample).length);
  const started = $derived(library.languages.filter((language) => !language.sample).length);
  const missing = $derived(SAMPLE_LESSONS.filter((id) => !library.lesson(id)).length);
  const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });

  $effect(() => {
    void library.clips;
    void navigator.storage?.estimate?.().then(({ usage = 0 }) => (used = size(usage)), () => {});
  });

  async function save() {
    busy = 'saving';
    result = '';
    await attempt(async () => {
      result = `Saved as ${await saveBackup()}. Keep it somewhere other than this device.`;
    });
    busy = '';
  }

  async function restore(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    busy = 'restoring';
    result = '';
    try {
      const { added, updated, copied, besides } = await restoreBackup(library, file);
      const parts = [`${added.toLocaleString()} added`, updated && `${updated.toLocaleString()} updated`, copied && `${copied.toLocaleString()} kept as copies, because their pictures differ`].filter(Boolean);
      const others = besides && [besides.languages && many(besides.languages, 'language'), besides.lessons && many(besides.lessons, 'lesson'), besides.recordings && many(besides.recordings, 'recording')].filter(Boolean);
      result = others ? `Restored ${others.join(', ')}.` : added || updated || copied ? `Restored. ${parts.join(', ')}.` : 'Everything in that backup is already here.';
      // Someone who has just moved here should land in their own language.
      const mine = languagesInOrder()[0];
      if (mine && !library.language(prefs.current.language)) prefs.set({ language: mine.id });
    } catch (error) {
      result = error instanceof DOMException && error.name === 'QuotaExceededError' ? 'There isn’t enough space on this device, so nothing was changed.' : error instanceof Error && !(error instanceof DOMException) ? error.message : 'That didn’t work, and nothing was changed.';
    }
    busy = '';
  }
</script>

<main class="wrap">
  <h1 tabindex="-1">Settings</h1>

  <section aria-labelledby="sync">
    <div class="about"><h2 id="sync">Sync</h2><p>Sign in with the same email on each device. You can pause sync here.</p></div>
    <div class="card"><Sync /></div>
  </section>

  <section aria-labelledby="backup">
    <div class="about"><h2 id="backup">Backup</h2><p>{storageCopy.backup}</p></div>
    <div class="card">
      <p class="line"><b>{own ? `${own} ${own === 1 ? 'lesson' : 'lessons'}, ${library.items.length.toLocaleString()} items` : started ? `${many(started, 'language')}, no lessons yet` : 'Nothing of your own yet'}</b><span class="soft">{prefs.current.saved ? `Last saved ${day.format(prefs.current.saved)}` : 'Never backed up'}</span></p>
      <div class="row">
        <button class="btn primary" disabled={!!busy || !library.languages.length} onclick={save}><Download />{busy === 'saving' ? 'Saving…' : 'Save a backup file'}</button>
        <label class="btn on-raised" aria-busy={busy === 'restoring'}><Upload />{busy === 'restoring' ? 'Restoring…' : 'Restore from a file'}<input type="file" class="hidden" accept=".glean,application/zip" disabled={!!busy} onchange={(event) => restore(event.currentTarget)} /></label>
      </div>
      <p class="result" role="status">{result}</p>
      <p class="soft small">Restoring adds missing items and keeps newer edits without replacing photos or recordings. Backups aren’t encrypted. Anyone with the file can open it.</p>
    </div>
  </section>

  <section aria-labelledby="immerse">
    <div class="about"><h2 id="immerse">{immerseCopy.title}</h2></div>
    <div class="card">
      <p>{immerseCopy.intro}</p>
      <div class="row"><a class="btn on-raised" href="#/import">{immerseCopy.title}</a></div>
    </div>
  </section>

  <section aria-labelledby="connected">
    <div class="about"><h2 id="connected">Connected apps</h2><p>{guide.settingsIntro}</p></div>
    <div class="card">
      <div class="apps">
        <p class="soft small" id="set-up">{guide.setupHeading}</p>
        <ul class="row" aria-labelledby="set-up">{#each providers as { id, name } (id)}<li><a class="btn small on-raised" href={path('connections', { app: id })}>{name}</a></li>{/each}</ul>
      </div>
      <div class="row"><a class="btn on-raised" href="#/connections">Connections and drafts</a></div>
    </div>
  </section>

  {#await unclaimed then found}
    {#if found}
      {const { what, when } = $derived(describe(found))}
      <section aria-labelledby="earlier">
        <div class="about"><h2 id="earlier">Earlier work</h2><p>Made on this device before Glean had accounts.</p></div>
        <div class="card">
          <p class="line"><b>{what}</b><span class="soft">Last changed on {when}</span></p>
          <div class="row"><button class="btn on-raised" onclick={() => attempt(() => account.take())}>Add to my account</button></div>
          <p class="soft small">Only one account can claim this work. Adding it turns off sync on this device. Turn sync back on when you’re ready to upload it.</p>
        </div>
      </section>
    {/if}
  {/await}

  <section aria-labelledby="practice">
    <div class="about"><h2 id="practice">Practice</h2></div>
    <div class="card list">
      <div class="set"><span>Speed</span><Pick class="btn small on-raised" label="Speed" value={prefs.current.rate} options={RATES.map((rate) => ({ value: rate, label: rate === 1 ? 'Normal speed' : `${rate}×` }))} onchange={(rate) => prefs.set({ rate })} /></div>
      <Stepper label="Pause to say it back" value={prefs.current.gap} min={0} max={15} show={(value) => (value ? `${value} s` : 'None')} onchange={(gap) => prefs.set({ gap })} />
      <Stepper label="Plays per recording" value={prefs.current.repeats} min={1} max={5} onchange={(repeats) => prefs.set({ repeats })} />
      <Stepper label="Choices in a quiz" value={prefs.current.choices} min={2} max={6} onchange={(choices) => prefs.set({ choices })} />
      <Switch label="Show what’s written while listening" checked={prefs.current.words} onchange={(words) => prefs.set({ words })} />
      <Switch label="Autoplay in Review" checked={prefs.current.onward} onchange={(onward) => prefs.set({ onward })} />
      <Switch label="Advance after recording" checked={prefs.current.quick} onchange={(quick) => prefs.set({ quick })} />
    </div>
  </section>

  <section aria-labelledby="device">
    <div class="about"><h2 id="device">This device</h2></div>
    <div class="card">
      <p class="line" role="status" aria-label="Offline">
        <b>{offline.status === 'ready' ? 'Ready to use offline' : offline.status === 'saving' ? 'Saving for offline use…' : offline.status === 'failed' ? 'Not saved for offline use' : 'Offline use isn’t available here'}</b>
        <span class="soft">{offline.status === 'ready' ? 'You can record and practice offline.' : offline.status === 'saving' ? 'Stay connected for a moment.' : offline.status === 'failed' ? 'Connect, then reload to try again.' : 'Your lessons are saved in this browser.'}</span>
      </p>
      {#if offline.status === 'failed'}<div class="row"><button class="btn small on-raised" onclick={() => location.reload()}>Reload</button></div>{/if}
      <p class="line"><b>{used ? `${used[0]!.toUpperCase()}${used.slice(1)} used` : 'Storage'}</b><span class="soft">{offline.kept ? 'Your browser will keep your lessons if space runs low.' : 'Your browser may clear lessons if space runs low. Keep a backup.'}</span></p>
      {#if offline.kept === false}<div class="row"><button class="btn small on-raised" onclick={() => offline.keep()}>Protect local storage</button></div>{/if}
    </div>
  </section>

  {#if library.languages.length}
    <section aria-labelledby="languages">
      <div class="about"><h2 id="languages">Languages</h2><p>Deleting a language also deletes its lessons.</p></div>
      <ul class="card list">
        {#each languagesInOrder() as language (language.id)}
          {const lessons = $derived(library.lessonsOf(language.id).length)}
          <li>
            <input value={language.name} maxlength="100" aria-label="Name of {language.name}" onchange={(event) => { const input = event.currentTarget; if (input.value.trim()) void attempt(() => library.renameLanguage(language.id, input.value)); else input.value = language.name; }} />
            <span class="soft small count">{language.sample ? 'Sample' : `${lessons} ${lessons === 1 ? 'lesson' : 'lessons'}`}</span>
            <button class="btn small quiet" onclick={() => discard(`${language.name} was deleted.`, () => library.deleteLanguage(language.id))}>Delete<span class="hidden">{language.name}</span></button>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  <section aria-labelledby="sample">
    <div class="about"><h2 id="sample">Sample lessons</h2><p>Try Glean with two lessons in Indonesian.</p></div>
    <div class="card">
      <div class="row">
        <a class="btn on-raised" href="#/sample">Open the sample</a>
        {#if missing && missing < SAMPLE_LESSONS.length}<button class="btn quiet" onclick={() => attempt(() => library.restoreSample())}>Bring back {missing === 1 ? 'the other lesson' : 'the rest'}</button>{/if}
        {#if library.language(SAMPLE_LANGUAGE) && currentLanguage()?.id !== SAMPLE_LANGUAGE}<button class="btn quiet" onclick={() => discard('The sample was removed.', () => library.deleteLanguage(SAMPLE_LANGUAGE))}>Remove it</button>{/if}
      </div>
      <p class="links small"><a href="/table/credits.txt" target="_blank" rel="noopener">Credits for On the table</a><a href="/animals/credits.txt" target="_blank" rel="noopener">Credits for Six animals</a><a href="/licenses.txt" target="_blank" rel="noopener">Licenses</a></p>
    </div>
  </section>

  <section aria-labelledby="account">
    <div class="about"><h2 id="account">Account</h2></div>
    <div class="card">
      <p class="line"><b class="email">{account.email || 'You’re signed in'}</b><span class="soft">{account.email ? 'Signed in on this device' : 'Connect to see your email.'}</span></p>
      <div class="row"><button class="btn on-raised" onclick={() => (leaving = true)}>Sign out</button></div>
      <p class="soft small">Signing out hides your library. Files on this device aren’t encrypted by Glean.</p>
    </div>
  </section>
</main>

{#if leaving}<SignOut onclose={() => (leaving = false)} />{/if}

<style>
  main { display: grid; gap: 44px; padding-block: clamp(20px, var(--short) * 0.04, 40px) 120px; }
  h1 { margin-bottom: -8px; }
  section { display: grid; grid-template-columns: minmax(0, 4fr) minmax(0, 7fr); gap: 16px clamp(24px, 5vw, 72px); align-items: start; }
  .about { display: grid; gap: 6px; padding-top: 4px; }
  .about p { color: var(--ink-2); max-width: 38ch; }
  .card { display: grid; gap: 16px; padding: 24px 26px; border-radius: 28px; background: var(--raised); }
  .list { gap: 4px; padding-block: 14px; }
  .line { display: grid; line-height: 1.4; }
  .email { overflow-wrap: anywhere; }
  .apps { display: grid; gap: 8px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; }
  .result:empty { display: none; }
  .result { padding: 12px 18px; border-radius: 16px; background: var(--paper); font-weight: 500; }
  .set { display: flex; align-items: center; justify-content: space-between; min-height: 52px; font-weight: 500; }
  li { display: flex; align-items: center; gap: 8px; }
  li input { flex: 1; min-height: 48px !important; padding: 4px 14px !important; margin-left: -14px; background: transparent !important; font-weight: 550; }
  li input:not(:focus-visible) { box-shadow: none !important; }
  .count { white-space: nowrap; }
  .links { display: flex; flex-wrap: wrap; gap: 0 20px; margin-block: -6px; color: var(--ink-2); }
  .links a { padding-block: 10px; }
  @media (hover: hover) { li input:hover:not(:focus-visible) { background: var(--paper) !important; } }
  @media (max-width: 820px) { section { grid-template-columns: minmax(0, 1fr); } main { gap: 34px; } .card { padding: 20px 20px; } .list { padding-block: 10px; } }
  @media (max-width: 480px) { .row .btn { white-space: normal; } }
  /* So whatever puts sync right is still on the first screen of the smallest phone. */
  @media (max-width: 360px) { h1 { margin-bottom: -18px; } section { row-gap: 10px; } .about { gap: 2px; } .card { padding: 16px 18px; } }
</style>
