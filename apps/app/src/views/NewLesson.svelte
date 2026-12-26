<script lang="ts">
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

<header><div class="wrap"><Wordmark /></div></header>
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
        <label class="level"><input type="radio" name="level" value={option.id} bind:group={level} /><span><b class="words">{option.name}</b><span>{option.blurb}</span></span></label>
      {/each}
    </fieldset>
    <p class="soft">This stays in this browser, on this device.</p>
    <div class="row"><button class="btn main" disabled={saving}>Start preparing</button><a class="btn plain" href="#/">Cancel</a></div>
  </form>
</main>

<style>
  header { background: var(--lilac); padding: calc(12px + env(safe-area-inset-top)) 0 12px; }
  form { display: grid; gap: 24px; max-width: 600px; padding-block: clamp(28px, 6vw, 64px); }
  legend { padding: 0; margin-bottom: 8px; font-weight: 650; }
  .level { display: flex; align-items: center; gap: 16px; min-height: 76px; padding: 12px 16px; border: 2px solid var(--lilac-line); cursor: pointer; }
  .level + .level { margin-top: -2px; }
  .level:first-of-type { border-radius: var(--radius) var(--radius) 0 0; }
  .level:last-of-type { border-radius: 0 0 var(--radius) var(--radius); }
  .level:has(:checked) { background: var(--lilac); border-color: var(--leaf); position: relative; }
  .level:has(:focus-visible) { outline: 3px solid var(--leaf); outline-offset: 2px; position: relative; }
  .level input { flex: none; width: 22px; height: 22px; margin: 0; accent-color: var(--leaf); }
  .level input:focus-visible { outline: none; }
  .level > span { display: grid; }
  .level b { font-size: 1.15rem; }
</style>
