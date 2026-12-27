<script lang="ts">
  import { ClipboardCopy, Pause, Pencil, Play, Plus, Trash2, Type, X } from '@lucide/svelte';
  import { tick, untrack } from 'svelte';
  import { prefersReducedMotion } from 'svelte/motion';
  import Activities from '../components/Activities.svelte';
  import Asks, { type Ask } from '../components/Asks.svelte';
  import Choose from '../components/Choose.svelte';
  import Disc from '../components/Disc.svelte';
  import Dock from '../components/Dock.svelte';
  import Glyph from '../components/Glyph.svelte';
  import Hear from '../components/Hear.svelte';
  import ImportSound from '../components/ImportSound.svelte';
  import ItemCard from '../components/ItemCard.svelte';
  import ItemSheet from '../components/ItemSheet.svelte';
  import LessonHead from '../components/LessonHead.svelte';
  import Photo from '../components/Photo.svelte';
  import RecordDisc from '../components/RecordDisc.svelte';
  import SavedParts from '../components/SavedParts.svelte';
  import Scrubber from '../components/Scrubber.svelte';
  import Setting from '../components/Setting.svelte';
  import Speed from '../components/Speed.svelte';
  import Thumb from '../components/Thumb.svelte';
  import Transcript from '../components/Transcript.svelte';
  import WordSheet from '../components/WordSheet.svelte';
  import Write from '../components/Write.svelte';
  import { clock } from '../lib/files';
  import { keyboard } from '../lib/keyboard.svelte';
  import { glide } from '../lib/glide';
  import { library } from '../lib/library.svelte';
  import { attempt, discard, notice, writes } from '../lib/notice.svelte';
  import { player } from '../lib/player.svelte';
  import { prefs } from '../lib/prefs.svelte';
  import { recorder } from '../lib/recorder.svelte';
  import { lessonPath, router } from '../lib/route.svelte';
  import { openAsTelling } from '../lib/story';
  import { sync } from '../lib/sync.svelte';
  import { plainText } from '../lib/transcript';
  import type { Lesson } from '../lib/types';

  let { lesson }: { lesson: Lesson } = $props();
  const tellings = $derived(library.tellingsOf(lesson.id));
  const telling = $derived(tellings.find((entry) => entry.id === router.query.get('telling')) ?? tellings[0]);
  const clip = $derived(telling && library.mainClip(telling));
  const words = $derived([...library.keptFrom(lesson.id), ...library.cardsOf(lesson.id)]);
  const asks = $derived(
    tellings.flatMap((entry) => (entry.lines ?? []).flatMap((line) => line.marks.filter((mark) => !(mark.itemId && library.item(mark.itemId))).map((mark): Ask => ({ telling: entry, line, mark })))),
  );
  const pages = ['', 'ask', 'words'] as const;
  const page = $derived(pages.find((entry) => entry === router.query.get('view')) ?? '');

  const go = (change: Record<string, string>) => router.refine(lessonPath(lesson.id, undefined, { telling: router.query.get('telling') ?? '', view: page, ...change }));

  let transcript = $state<Transcript>();
  let editing = $state<string | null>(null);
  let adding = $state(false);
  let writing = $state(false);
  let details = $state(false);
  let intro = $state<HTMLElement>();
  /** Opens or closes what's known about the story. Someone using keys goes along with it. */
  async function detail(on: boolean, event: MouseEvent) {
    const keys = !event.detail;
    await glide(intro, () => (details = on));
    if (keys) intro?.querySelector<HTMLElement>('input, textarea, button')?.focus();
  }

  // Recording

  const recording = $derived(recorder.busy && recorder.target?.lessonId === lesson.id && recorder.target.itemId === null);
  const making = $derived(recording || adding || !tellings.length);
  /** The first release kept a story as cards, and they may be all there is. */
  const parts = $derived(tellings.length || recording ? [] : words);
  function made(id: string) {
    adding = false;
    go({ telling: id, view: '' });
  }
  const bring = async (sound: Blob, seconds: number | null, name: string) => made(await library.addTelling(lesson.id, sound, 'imported', seconds, name));

  // Listening. The place in each recording is kept, whatever else gets played in between.

  let at = $state(0);
  const clipId = $derived(clip?.id);
  const tellingId = $derived(telling?.id);
  $effect(() => {
    const [now, id] = [clipId, tellingId];
    if (!now || !id) return;
    let kept = untrack(() => prefs.current.places[id] ?? 0);
    at = kept;
    $effect(() => {
      if (player.current !== now) return;
      const { time, length } = player;
      at = length && time > length - 0.5 ? 0 : time;
      if (Math.abs(at - kept) > 5) prefs.leave(id, (kept = at));
    });
    return () => prefs.leave(id, at);
  });
  // Ready to be scrubbed before it's ever played.
  $effect(() => {
    if (clip && !player.current && !making && !editing) untrack(() => void player.open(clip, at));
  });

  const playing = $derived(!!clip && player.isOn(clip.id));
  let left = -1;
  function toggle() {
    if (!clip) return;
    if (playing) {
      player.pause();
      left = player.time;
    } else if (player.current === clip.id && player.time > 0) {
      // Coming back after writing something down, the last words are worth hearing again.
      if (Math.abs(player.time - left) < 0.05 && player.time < player.length - 0.3) player.skip(-1.5);
      player.toggle(clip);
    } else void player.play(clip, { from: at });
  }

  function key(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented || making) return;
    const node = event.target as HTMLElement;
    if (node.closest('dialog, [role="menu"]')) return;
    const typing = !!node.closest('input:not([type="range"]), textarea');
    if (event.key === 'Escape' || (event.key === ' ' && !typing && !node.closest('button, a, label'))) {
      event.preventDefault();
      toggle();
    } else if (!typing && (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !node.closest('input')) {
      event.preventDefault();
      player.skip(event.key === 'ArrowLeft' ? -3 : 3);
    }
  }

  // The player comes up with a phone's keyboard, so it can end up over the field being filled in.
  // The browser has brought that into view by then, but it knows nothing of the player.
  let deck = $state<HTMLElement>();
  let settling: ReturnType<typeof setTimeout> | undefined;
  function uncover() {
    clearTimeout(settling);
    settling = setTimeout(() => {
      const field = document.activeElement;
      if (!deck || !field?.matches('main :is(input, textarea)') || field.closest('.transcript, .deck, dialog')) return;
      const [at, over] = [field.getBoundingClientRect(), deck.getBoundingClientRect()];
      const covered = at.right > over.left && at.left < over.right ? at.bottom + 20 - over.top : 0;
      if (covered > 0) scrollBy({ top: Math.min(covered, at.top), behavior: prefersReducedMotion.current ? 'auto' : 'smooth' });
    }, 350);
  }
  $effect(() => keyboard.moved(uncover));
  $effect(() => () => clearTimeout(settling));

  // Following a word back to where it was heard

  const line = $derived(router.query.get('line'));
  $effect(() => {
    if (!line || !transcript) return;
    untrack(() => {
      const found = telling?.lines?.find((entry) => entry.id === line);
      transcript!.find(line);
      if (clip && found?.at != null) void player.open(clip, found.at).then(() => player.seek(found.at!));
    });
  });

  async function show({ telling: from, line: spot }: Ask) {
    go({ telling: from.id, view: '', line: '' });
    await tick();
    transcript?.find(spot.id);
    const sound = library.mainClip(from);
    if (sound && spot.at !== null) void player.play(sound, { from: spot.at });
  }

  async function keep(lineId: string, markId: string) {
    const mark = telling?.lines?.find((entry) => entry.id === lineId)?.marks.find((entry) => entry.id === markId);
    const known = library.item(mark?.itemId);
    if (known) return void (editing = known.id);
    const id = await attempt(() => library.keepWord(telling!.id, lineId, markId));
    if (id) notice.show(`“${library.item(id)?.expression}” saved and bookmarked.`);
  }

  async function copy() {
    await transcript?.save();
    await attempt(async () => {
      await navigator.clipboard.writeText(plainText(telling?.lines));
      notice.show('The transcript was copied.');
    });
  }

  function remove() {
    if (!telling) return;
    const { id, cue } = telling;
    player.stop();
    go({ telling: '' });
    void discard(`${cue} was deleted.`, () => library.deleteItem(id));
  }
</script>

<svelte:window onkeydown={key} />

<main class="wrap" onfocusin={uncover}>
  <LessonHead {lesson}>
    {#snippet menu(close)}
      {#if telling}
        <button role="menuitem" onclick={() => { close(); adding = true; player.stop(); }}><Plus />Add another recording</button>
        <button role="menuitem" disabled={!telling.lines?.some((entry) => entry.text)} onclick={() => { close(); void copy(); }}><ClipboardCopy />Copy the transcript</button>
        <button role="menuitem" onclick={() => { close(); remove(); }}><Trash2 />Delete “{telling.cue}”</button>
      {/if}
    {/snippet}
  </LessonHead>

  {#if recording}
    <!-- Something to glance at while someone is talking. -->
    {#if lesson.about}<p class="soft" dir="auto">{lesson.about}</p>{/if}
  {:else}
    {const open = $derived((!tellings.length && !parts.length) || details)}
    <div class={{ slim: !open }} bind:this={intro}>
      {#if open}<div class="setting"><Setting {lesson} speaker label="What it’s about" placeholder="What would you like to ask?" />{#if details}<button class="btn small" onclick={(event) => detail(false, event)}>Done</button>{/if}</div>
      {:else}<button class="brief" onclick={(event) => detail(true, event)}><span dir="auto">{[lesson.speaker && `Told by ${lesson.speaker}.`, lesson.about].filter(Boolean).join(' ') || 'Add the speaker and topic'}</span><Pencil size={16} /></button>{/if}
    </div>
  {/if}

  {#if parts.length}
    <section class="parts" aria-labelledby="parts">
      <h2 id="parts">{parts.length} {parts.length === 1 ? 'part' : 'parts'}</h2>
      <ul>
        {#each parts as item (item.id)}
          {const sound = $derived(library.mainClip(item))}
          {const name = $derived(library.cueOf(item) || item.expression.slice(0, 80) || 'Untitled')}
          <li>
            <button class="part" aria-label="Open {name}" onclick={() => (sound ? openAsTelling(item) : (editing = item.id))}>
              <Thumb {item} size={64} />
              <span class="what"><b dir="auto">{name}</b>{#if item.cue && item.expression}<span class="said" dir="auto">{item.expression.slice(0, 240)}</span>{/if}<span class="soft small">{sound ? [sound.seconds && clock(sound.seconds), item.expression ? 'with its transcript' : 'not written down yet'].filter(Boolean).join(', ') : 'Not recorded yet'}</span></span>
            </button>
            <Hear clip={sound} {name} />
          </li>
        {/each}
      </ul>
      <Activities {lesson} items={parts} />
      {#if recorder.error}<p class="problem" role="alert">{recorder.error}</p>{/if}
    </section>
  {:else if making}
    <section class={['making', { on: recording }]} aria-labelledby="making">
      {#if recording}
        <h2 id="making" class="nums big" role="timer" aria-label="Recording, {clock(recorder.seconds)}">{clock(recorder.seconds)}</h2>
        <p>{recorder.phase === 'paused' ? 'Paused' : recorder.phase === 'saving' ? 'Saving…' : 'Recording…'}</p>
        <SavedParts />
      {:else}
        <h2 id="making">{tellings.length ? 'Add another recording' : 'Record the story'}</h2>
        <p>{sync.enabled ? 'Ask the speaker before you record or save their voice online.' : 'Ask the speaker’s permission before you record.'}</p>
        {#if recorder.error}<p class="problem" role="alert">{recorder.error}</p>{/if}
      {/if}
    </section>
  {:else if telling}
    {#if tellings.length > 1}
      <div class="tellings" role="group" aria-label="Recordings">
        {#each tellings as entry (entry.id)}<button class={['btn small', { picked: entry.id === telling.id }]} aria-pressed={entry.id === telling.id} onclick={() => go({ telling: entry.id, line: '' })}>{entry.cue}</button>{/each}
      </div>
    {/if}
    <div class="views"><Choose fill label="Show" value={page} options={[{ value: '', label: 'Transcript' }, { value: 'ask', label: asks.length ? `To ask, ${asks.length}` : 'To ask' }, { value: 'words', label: words.length ? `Words, ${words.length}` : 'Words' }]} onchange={(view) => go({ view, line: '' })} /></div>

    <div class="room" data-page={page}>
      <section class="script" aria-label="Transcript of {telling.cue}">
        {#key telling.id}
          <input class="name" value={telling.cue} maxlength="200" aria-label="Name of this recording" onchange={(event) => { const input = event.currentTarget; const cue = input.value.trim(); if (cue) void attempt(() => library.updateItem(telling.id, () => ({ cue }))); else input.value = telling.cue; }} />
          {#if telling.image}<div class="scene"><Photo media={telling.image} alt={telling.cue} size="whole" /></div>{/if}
          {#if telling.note}<Write value={telling.note} label="Note" lines={2} maxlength={5000} onsave={writes(telling.id, 'note')} />{/if}
          <Transcript bind:this={transcript} {telling} {clip} onkeep={keep} />
        {/key}
        {#if (telling.lines?.length ?? 0) < 2}
          <p class="soft small hint">Enter starts a new line. Tap a timestamp to replay it. <span class="keys">Esc plays or pauses.</span></p>
        {/if}
      </section>

      <aside>
        <section class="asking" aria-labelledby="asking">
          <h2 id="asking">To ask {#if asks.length}<span class="nums">{asks.length}</span>{/if}</h2>
          {#if asks.length}<Asks {asks} ready={async () => transcript?.save()} onshow={show} />
          {:else}<p class="soft">Select a word in the transcript and choose “Ask about” to save it here.</p>{/if}
        </section>
        <section class="kept" aria-labelledby="kept">
          <h2 id="kept">Words from this story {#if words.length}<span class="nums">{words.length}</span>{/if}</h2>
          {#if words.length}
            <Activities {lesson} items={words} compact />
            <ul>{#each words as item, n (item.id)}<li><ItemCard {item} {n} onopen={() => { player.stop(); editing = item.id; }} /></li>{/each}</ul>
          {:else}<p class="soft">Words you save here link back to the original line.</p>{/if}
          <button class="btn small add" onclick={() => (writing = true)}><Type />Add a word</button>
        </section>
      </aside>
    </div>
  {/if}

  <div class={['deck', { typing: keyboard.height > 120 }]} bind:this={deck}>
    <Dock>
      {#if making}
        <div class="left">{#if !recording}<ImportSound class="tool" onsound={bring} label="Import" />{/if}</div>
        <!-- Its first part may already be kept when a long take stops short. This stays open, to say so and carry on. -->
        <RecordDisc target={{ lessonId: lesson.id, itemId: null }} prepare={async () => { adding = true; return { lessonId: lesson.id, itemId: null }; }} timer={false} onkeep={made} />
        <div class="right">
          {#if recording}
            {#if recorder.phase === 'paused'}<button class="tool" onclick={() => recorder.resume()}><Play />Carry on</button>
            {:else}<button class="tool" onclick={() => recorder.pause()}><Pause />Pause</button>{/if}
          {:else if tellings.length}<button class="tool" onclick={() => (adding = false)}><X />Cancel</button>{/if}
        </div>
      {:else}
        <div class="across"><Scrubber {clip} {at} marks={asks.flatMap((ask) => (ask.telling.id === telling?.id && ask.line.at !== null ? [ask.line.at] : []))} /></div>
        <div class="left"><Speed /><button class="tool" onclick={() => player.skip(-3)}><Glyph name="back" size={26} />Back</button></div>
        <Disc label={playing ? 'Pause' : 'Play'} disabled={!clip} onclick={toggle}><Glyph name={playing ? 'pause' : 'play'} size={32} /></Disc>
        <div class="right"><button class="tool" onclick={() => player.skip(3)}><Glyph name="forward" size={26} />Skip</button><button class="tool" onclick={() => { adding = true; player.stop(); }}><Plus />Record</button></div>
      {/if}
    </Dock>
  </div>
</main>

{#if editing}<ItemSheet bind:id={editing} among={words} onclose={() => (editing = null)} />{/if}
{#if writing}<WordSheet title="Add a word" onadd={(entry) => library.addItem(lesson.id, entry)} onclose={() => (writing = false)} />{/if}

<style>
  main { display: grid; gap: 20px; align-content: start; padding-block: calc(18px + env(safe-area-inset-top)) calc(260px + var(--keyboard, 0px)); }
  .setting { display: grid; gap: 12px; justify-items: start; }
  .setting > :global(section) { width: 100%; }
  .slim { margin-top: -14px; }
  .brief { display: flex; align-items: center; gap: 10px; max-width: calc(100% + 24px); min-height: 44px; margin-inline: -12px; padding: 6px 12px; border-radius: 14px; color: var(--ink-2); text-align: left; }
  .brief span { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
  .making { display: grid; justify-items: center; align-content: center; gap: 10px; min-height: calc(var(--short) * 0.34); padding: 24px 12px; text-align: center; }
  .making h2 { font-size: clamp(1.625rem, 1.3rem + 1.4vw, 2.25rem); letter-spacing: -0.03em; }
  .making.on { min-height: calc(var(--short) * 0.46); }
  .making .big { font-size: clamp(4rem, 2.6rem + 7vw, 7.5rem); line-height: 1; letter-spacing: -0.05em; }
  .making p { max-width: 46ch; color: var(--ink-2); text-wrap: balance; }
  .making .problem, .parts .problem { color: var(--ink); font-weight: 550; }
  .parts { display: grid; gap: 16px; padding-top: 12px; }
  .parts ul { display: grid; gap: 10px; }
  .parts li { display: flex; align-items: center; gap: 12px; padding: 12px 16px 12px 12px; border-radius: 24px; background: var(--raised); }
  .part { flex: 1; display: flex; align-items: center; gap: 16px; text-align: left; }
  .part b { overflow-wrap: anywhere; }
  .what { flex: 1; display: grid; gap: 1px; line-height: 1.35; }
  .what .said { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; font-size: 1.125rem; font-weight: 400; }
  .parts li > :global(.hear) { background: var(--paper); }
  .scene { height: clamp(160px, var(--short) * 0.28, 280px); border-radius: 20px; overflow: hidden; background: var(--sunken); }
  .tellings { display: flex; gap: 8px; margin-inline: calc(-1 * var(--gutter)); padding: 3px var(--gutter); overflow-x: auto; scrollbar-width: none; }
  .tellings > :global(*) { flex: none; }
  .picked { background: var(--ink); color: var(--paper); }
  .views { display: none; }
  .room { display: grid; grid-template-columns: minmax(0, 1fr) minmax(300px, 356px); gap: clamp(28px, 4vw, 64px); align-items: start; }
  .script { display: grid; gap: 10px; }
  .name { min-height: 44px !important; margin-left: -4px; padding: 4px 16px !important; background: transparent !important; font-weight: 600; font-size: 1.25rem !important; letter-spacing: -0.018em; }
  .name:not(:focus-visible) { box-shadow: none !important; }
  .hint { max-width: 56ch; padding-left: 56px; }
  aside { display: grid; gap: 36px; }
  aside section { display: grid; gap: 10px; }
  aside h2 { display: flex; align-items: center; min-height: 44px; }
  aside h2 .nums { margin-left: 8px; color: var(--ink-2); font-weight: 500; }
  aside ul { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px 14px; }
  .add { justify-self: start; }
  .deck { position: fixed; z-index: 4; inset: auto var(--to, 0) 0 var(--from, 0); transform: translateY(calc(-1 * var(--keyboard, 0px))); pointer-events: none; }
  .deck > :global(.floor > *) { pointer-events: auto; }
  /* Words fade out before they reach the controls. */
  main:has(.room, .parts) .deck::before { content: ''; position: absolute; z-index: -1; inset: -44px 0 0; background: linear-gradient(to top, var(--paper) 58%, rgb(243 240 232 / 0)); }
  /* While a phone's keyboard is up, only what's needed to keep writing. */
  .typing :global(.across) { display: none; }
  .typing :global(.disc) { width: 52px; height: 52px; }
  .typing :global(.tool) { min-height: 46px; }
  .typing :global(.floor) { padding-block: 6px 6px; }
  .typing :global(.dock) { padding-block: 5px; border-radius: 34px; }
  @media (hover: hover) { .brief:hover { color: var(--ink); background: rgb(28 26 24 / 0.05); } .name:hover:not(:focus-visible) { background: rgb(28 26 24 / 0.04) !important; } }
  @media (min-width: 961px) {
    /* The controls sit under the transcript they play, clear of the questions beside it. */
    main:has(.room) { --from: max(var(--gutter), 50% - 600px); --to: calc(max(var(--gutter), 50% - 600px) + 356px + clamp(28px, 4vw, 64px)); }
    /* However long the transcript is, what to ask stays next to it. */
    aside { position: sticky; top: 8px; max-height: calc(100dvh - 16px); margin: -8px; padding: 8px 8px 24px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none; }
  }
  @media (max-width: 960px) {
    .views { display: block; }
    .room { grid-template-columns: minmax(0, 1fr); }
    .room:not([data-page='']) .script, .room:not([data-page='ask']) .asking, .room:not([data-page='words']) .kept, .room[data-page=''] aside { display: none; }
    aside h2 { display: none; }
    aside ul { grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); }
  }
  @media (max-width: 699px) { .making:not(.on) { min-height: 0; padding-block: 8px; } .hint { padding-left: 38px; } .keys { display: none; } }
</style>
