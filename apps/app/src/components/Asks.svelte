<script lang="ts">
  import { X } from '@lucide/svelte';
  import { clock } from '../lib/files';
  import { library } from '../lib/library.svelte';
  import { attempt, notice } from '../lib/notice.svelte';
  import { player } from '../lib/player.svelte';
  import { endOf } from '../lib/transcript';
  import type { Item, Line, Mark } from '../lib/types';
  import Glyph from './Glyph.svelte';

  export interface Ask {
    telling: Item;
    line: Line;
    mark: Mark;
  }
  /** What to ask the speaker about. Once it makes sense, it's a word like any other. */
  let { asks, ready, onshow }: {
    asks: Ask[];
    /** Makes sure the latest writing is saved before anything is built on it. */
    ready: () => Promise<void>;
    onshow: (ask: Ask) => void;
  } = $props();
  const answers = $state<Record<string, string>>({});

  function hear({ telling, line }: Ask) {
    const clip = library.mainClip(telling);
    if (!clip) return;
    if (player.isOn(clip.id)) return player.pause();
    void player.play(clip, { from: line.at ?? 0, to: endOf(telling.lines ?? [], (telling.lines ?? []).indexOf(line)) });
  }

  const keep = ({ telling, line, mark }: Ask) => attempt(async () => {
    await ready();
    await library.keepWord(telling.id, line.id, mark.id, answers[mark.id]);
    notice.show(`“${line.text.slice(mark.from, mark.to)}” is one of your words now, bookmarked.`);
    delete answers[mark.id];
  });

  const forget = ({ telling, line, mark }: Ask) => attempt(async () => {
    await ready();
    await library.updateItem(telling.id, (item) => ({ lines: item.lines?.map((entry) => (entry.id === line.id ? { ...entry, marks: entry.marks.filter((other) => other.id !== mark.id) } : entry)) }));
  });
</script>

<ul>
  {#each asks as ask (ask.mark.id)}
    {const phrase = $derived(ask.line.text.slice(ask.mark.from, ask.mark.to))}
    <li class="rise">
      <div class="phrase">
        <b class="said" dir="auto">{phrase}</b>
        <button class="round small" aria-label="Stop asking about {phrase}" onclick={() => forget(ask)}><X /></button>
      </div>
      <p class="said line" dir="auto">{ask.line.text}</p>
      <div class="go">
        <button class="btn small on-raised" onclick={() => hear(ask)}><Glyph name="play" size={15} />Hear it</button>
        <button class="btn small quiet nums" onclick={() => onshow(ask)}>{ask.line.at === null ? 'Find it' : `At ${clock(ask.line.at)}`}</button>
      </div>
      <form onsubmit={(event) => { event.preventDefault(); void keep(ask); }}>
        <input bind:value={answers[ask.mark.id]} maxlength="200" autocomplete="off" aria-label="What {phrase} means" placeholder="What did you find out?" />
        <button class="btn small primary">Keep as a word</button>
      </form>
    </li>
  {/each}
</ul>

<style>
  ul { display: grid; gap: 12px; }
  li { display: grid; gap: 8px; padding: 16px 18px 18px; border-radius: 22px; background: var(--raised); }
  .phrase { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .phrase b { padding: 0 6px 2px; margin-left: -6px; border-radius: 8px; background: var(--gold); font-size: 1.5rem; line-height: 1.3; }
  .phrase button { margin-right: -8px; color: var(--ink-2); }
  .line { font-weight: 400; font-size: 1.0625rem; line-height: 1.45; color: var(--ink-2); }
  .go { display: flex; gap: 4px; }
  form { display: grid; gap: 8px; }
  input { background: var(--paper) !important; min-height: 48px !important; }
  form .btn { justify-self: start; }
</style>
