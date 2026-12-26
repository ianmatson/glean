<script lang="ts">
  import { ArrowRight, X } from '@lucide/svelte';
  import LevelGlyph from '../components/LevelGlyph.svelte';
  import Wordmark from '../components/Wordmark.svelte';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import { go, lessonPath } from '../lib/route.svelte';
  import { LEVELS, type Level } from '../lib/types';

  const known = library.languages.filter((language) => !language.sample);
  let language = $state(known.toSorted((a, b) => b.updatedAt - a.updatedAt)[0]?.name ?? '');
  let title = $state('');
  let level = $state<Level>('words');
  let saving = $state(false);

  async function create(event: SubmitEvent) {
    event.preventDefault();
    saving = true;
    const id = await attempt(() => library.createLesson({ language, title, level }));
    saving = false;
    if (id) go(lessonPath(id, 'prepare'));
  }
</script>

<header class="wrap"><Wordmark /></header>
<main class="wrap">
  <form onsubmit={create}>
    <h1 tabindex="-1">New lesson</h1>
    <label class="field">
      <span>Language</span>
      <input bind:value={language} required pattern=".*\S.*" maxlength="100" list="languages" autocomplete="off" placeholder="Whatever its speakers call it" />
      <small>Any name works. Glean doesn’t need to know the language.</small>
    </label>
    <datalist id="languages">{#each known as entry (entry.id)}<option value={entry.name}></option>{/each}</datalist>
    <label class="field"><span>Lesson name</span><input bind:value={title} maxlength="100" placeholder="First pictures" /></label>
    <fieldset>
      <legend>What’s in it?</legend>
      {#each LEVELS as option (option.id)}
        <label class="level"><input type="radio" name="level" value={option.id} bind:group={level} /><span><b>{option.name}</b><span>{option.blurb}</span></span><LevelGlyph level={option.id} /></label>
      {/each}
    </fieldset>
    <p class="soft">This stays in this browser, on this device.</p>
    <div class="row"><button class="btn main" disabled={saving}><ArrowRight />Start preparing</button><a class="btn" href="#/"><X />Cancel</a></div>
  </form>
</main>

<style>
  header { padding-top: calc(14px + env(safe-area-inset-top)); }
  form { display: grid; gap: 32px; max-width: 660px; padding-block: clamp(20px, 5vh, 56px); }
  h1 { margin-bottom: 4px; }
  legend { padding: 0; margin-bottom: 10px; font-weight: 700; font-size: 0.9375rem; }
  .level { display: flex; align-items: center; gap: 18px; min-height: 80px; padding: 10px 0; border-top: 1px solid var(--ink); cursor: pointer; }
  .level:last-of-type { border-bottom: 1px solid var(--ink); }
  .level input { appearance: none; flex: none; width: 30px; height: 30px; margin: 0; border-radius: 50%; box-shadow: inset 0 0 0 1.5px var(--ink); cursor: pointer; }
  .level input:checked { background: var(--ink); }
  .level > span { flex: 1; display: grid; gap: 1px; color: var(--ink-soft); font-size: 0.9375rem; }
  .level b { color: var(--ink); font-size: 1.25rem; font-weight: 500; letter-spacing: -0.02em; }
  .level :global(svg) { flex: none; color: var(--hair); }
  .level:has(:checked) :global(svg) { color: var(--ink); }
  @media (max-width: 420px) { .level { gap: 14px; } .level :global(svg) { width: 46px; } }
</style>
