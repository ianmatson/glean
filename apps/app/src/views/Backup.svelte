<script lang="ts">
  import { ArrowLeft, Download, FolderOpen } from '@lucide/svelte';
  import { createBackup, restoreBackup } from '../lib/backup';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';

  let choice = $state('');
  let working = $state('');
  let result = $state('');
  let protectedStorage = $state<boolean | null>(null);
  navigator.storage?.persisted?.().then((value) => (protectedStorage = value), () => {});

  async function save() {
    working = 'save';
    result = '';
    await attempt(async () => {
      const file = await createBackup(library, choice || undefined);
      const link = document.createElement('a');
      const name = (library.lesson(choice)?.title ?? 'library').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-');
      const now = new Date();
      link.download = `glean-${name}-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.glean`;
      link.href = URL.createObjectURL(file);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      result = `Backup made: ${link.download}. Keep it somewhere other than this device.`;
    });
    working = '';
  }

  async function restore(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    working = 'restore';
    result = '';
    await attempt(async () => {
      const { added, updated, copied } = await restoreBackup(library, new Uint8Array(await file.arrayBuffer()));
      result = `Restored. ${added} added, ${updated} updated.`;
      if (copied) result += ` ${copied} had a different picture here, so both are kept.`;
    });
    working = '';
  }
</script>

<header class="wrap"><a class="btn" href="#/"><ArrowLeft />All lessons</a></header>
<main class="wrap">
  <h1 tabindex="-1">Backup</h1>
  <p class="lede">Your lessons live only in this browser. {protectedStorage ? 'It has agreed to keep them, but' : 'It may clear them if space runs low or Glean goes unused, and'} a lost device takes them with it. A backup file holds your pictures, notes and recordings.</p>
  <div class="two">
    <section>
      <h2>Make a backup</h2>
      <label class="field"><span>Include</span>
        <select bind:value={choice}><option value="">Everything</option>{#each library.lessons as lesson (lesson.id)}<option value={lesson.id}>{lesson.title} ({library.language(lesson.languageId)?.name})</option>{/each}</select>
      </label>
      <button class="btn main" disabled={!!working || !library.lessons.length} onclick={save}><Download />{working === 'save' ? 'Making it…' : 'Save a backup file'}</button>
      <p class="soft">Anyone with the file can open it. It isn’t encrypted, so share it with care.</p>
    </section>
    <section>
      <h2>Restore or add lessons</h2>
      <p>Choose a .glean file. Glean adds what’s missing and never replaces a picture or recording you already have.</p>
      <!-- No accept list: iPads grey out file types they don't know. -->
      <label class="btn"><FolderOpen />{working === 'restore' ? 'Restoring…' : 'Choose a file'}<input class="hidden" type="file" disabled={!!working} onchange={restore} /></label>
    </section>
  </div>
  <p class="result" role="status">{result}</p>
</main>

<style>
  header { padding-top: calc(14px + env(safe-area-inset-top)); }
  main { display: grid; gap: 28px; padding-block: clamp(20px, 5vh, 56px); }
  .lede { max-width: 58ch; font-size: 1.1875rem; }
  .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: 36px clamp(28px, 6vw, 88px); margin-top: 12px; }
  section { display: grid; gap: 20px; align-content: start; justify-items: start; padding-top: 14px; border-top: 1.5px solid var(--ink); }
  .field { width: 100%; }
  .result { font-weight: 700; overflow-wrap: anywhere; }
</style>
