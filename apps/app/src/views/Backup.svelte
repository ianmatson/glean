<script lang="ts">
  import { ChevronLeft, Download, FolderOpen } from '@lucide/svelte';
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

<header><div class="wrap"><a class="btn plain" href="#/"><ChevronLeft size={22} />All lessons</a></div></header>
<main class="wrap">
  <h1 tabindex="-1">Backup</h1>
  <p class="lede">Your lessons live only in this browser. {protectedStorage ? 'It has agreed to keep them, but' : 'It may clear them if space runs low or Glean goes unused, and'} a lost device takes them with it. A backup file holds your pictures, notes and recordings.</p>
  <div class="two">
    <section>
      <h2>Make a backup</h2>
      <label class="field"><span>Include</span>
        <select bind:value={choice}><option value="">Everything</option>{#each library.lessons as lesson (lesson.id)}<option value={lesson.id}>{lesson.title} ({library.language(lesson.languageId)?.name})</option>{/each}</select>
      </label>
      <button class="btn main" disabled={!!working || !library.lessons.length} onclick={save}><Download size={20} />{working === 'save' ? 'Making it…' : 'Save a backup file'}</button>
      <p class="soft">Anyone with the file can open it. It isn’t encrypted, so share it with care.</p>
    </section>
    <section>
      <h2>Restore or add lessons</h2>
      <p>Choose a .glean file. Glean adds what’s missing and never replaces a picture or recording you already have.</p>
      <!-- No accept list: iPads grey out file types they don't know. -->
      <label class="btn"><FolderOpen size={20} />{working === 'restore' ? 'Restoring…' : 'Choose a file'}<input class="hidden" type="file" disabled={!!working} onchange={restore} /></label>
    </section>
  </div>
  <p class="result" role="status">{result}</p>
</main>

<style>
  header { background: var(--lilac); padding: calc(12px + env(safe-area-inset-top)) 0 12px; }
  header .btn { margin-left: -12px; }
  main { display: grid; gap: 24px; padding-block: clamp(28px, 5vw, 56px); }
  .lede { max-width: 62ch; font-size: 1.125rem; }
  .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: 24px; }
  section { display: grid; gap: 16px; align-content: start; justify-items: start; padding: clamp(20px, 3vw, 32px); border-radius: 18px; background: var(--lilac-pale); }
  .field { width: 100%; }
  select { width: 100%; min-height: 48px; padding: 10px 12px; border: 2px solid #8b9c94; border-radius: var(--radius); background: #fff; }
  .result { font-weight: 650; overflow-wrap: anywhere; }
</style>
