<script lang="ts">
  import { ArrowRight, Ellipsis } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import Bookmark from '../../components/Bookmark.svelte';
  import Finish from '../../components/Finish.svelte';
  import Glyph from '../../components/Glyph.svelte';
  import ImportSound from '../../components/ImportSound.svelte';
  import Menu from '../../components/Menu.svelte';
  import RecordDisc from '../../components/RecordDisc.svelte';
  import SavedParts from '../../components/SavedParts.svelte';
  import Session from '../../components/Session.svelte';
  import Spread from '../../components/Spread.svelte';
  import Steps from '../../components/Steps.svelte';
  import Takes from '../../components/Takes.svelte';
  import Write from '../../components/Write.svelte';
  import { library } from '../../lib/library.svelte';
  import { attempt } from '../../lib/notice.svelte';
  import { player } from '../../lib/player.svelte';
  import type { Pool } from '../../lib/pool';
  import { prefs } from '../../lib/prefs.svelte';
  import { recorder } from '../../lib/recorder.svelte';
  import { lessonPath } from '../../lib/route.svelte';
  import { sync } from '../../lib/sync.svelte';

  /** One thing after another, while the speaker is there. Every take is kept. */
  let { pool }: { pool: Pool } = $props();
  // Told another way, a routine still has all its steps, recorded or not.
  const pass = untrack(() => pool.pass ?? '');
  const ids = untrack(() => (pass ? library.cardsOf(pool.lesson!.id) : pool.items).map((item) => item.id));
  const list = $derived(ids.flatMap((id) => library.item(id) ?? []));
  const has = (index: number) => {
    const item = list[index] && library.told(list[index], pass);
    return !!item && !!library.mainClip(item);
  };
  let at = $state(untrack(() => Math.max(0, list.findIndex((_, index) => !has(index)))));
  let from = $state(1);
  let over = $state(false);
  const card = $derived(list[Math.min(at, list.length - 1)]);
  const item = $derived(card && library.told(card, pass));
  const clip = $derived(item && library.mainClip(item));
  const done = $derived(list.filter((_, index) => has(index)).length);
  let mic = $state<RecordDisc>();
  let element = $state<HTMLTextAreaElement>();

  /** The item to write and record onto. Another telling of a step only exists once there's something in it. */
  async function ready(stepId = card!.id): Promise<string> {
    const step = library.item(stepId)!;
    return library.told(step, pass)?.id ?? library.addItem(step.lessonId, { stepId, passId: pass });
  }
  const write = (stepId: string) => (value: string) => void attempt(async () => library.updateItem(await ready(stepId), () => ({ expression: value })));

  async function go(to: number) {
    player.stop();
    await recorder.stop();
    recorder.error = '';
    from = Math.sign(to - at) || 1;
    if (to >= list.length) return void (over = true);
    at = Math.max(0, to);
  }
  async function kept() {
    recorder.error = '';
    if (prefs.current.quick) await go(at + 1);
  }
  const playing = $derived(player.isOn(clip?.id));
</script>

<Session
  title={pool.name} back={pool.back}
  keys={over ? {} : { ' ': () => void mic?.press(), Enter: () => void mic?.press(), ArrowRight: () => void go(at + 1), ArrowLeft: () => void go(at - 1), p: () => clip && player.tap(clip), e: () => element?.focus() }}
>
  {#snippet progress()}{#if !over}<Steps {at} of={list.length} marks={list.map((_, index) => (has(index) ? 'done' : ''))} label="{at + 1} of {list.length}, {done} recorded" />{/if}{/snippet}
  {#snippet options()}
    {#if !over && card}
      <Bookmark item={card} />
      <Menu aria-label="More">
        {#snippet trigger()}<Ellipsis />{/snippet}
        {#snippet children(close)}<button role="menuitemcheckbox" aria-checked={prefs.current.quick} onclick={() => { prefs.set({ quick: !prefs.current.quick }); close(); }}><span>Advance automatically<small>Move on when you stop recording</small></span></button>{/snippet}
      </Menu>
    {/if}
  {/snippet}

  {#if over || !card}
    <Finish title={done === list.length ? (list.length === 1 ? 'Recorded' : `All ${list.length} recorded`) : `${done} of ${list.length} recorded`}>
      {done === list.length ? 'You can listen offline.' : 'You can record the rest later.'}
      {#snippet actions()}
        {#if done < list.length}<button class="btn" onclick={() => { over = false; at = list.findIndex((_, index) => !has(index)); }}>Record the rest</button>{/if}
        {#if done && pool.lesson}<a class="btn" href={lessonPath(pool.lesson.id, 'check', { pass })}>Check what you wrote</a>{/if}
        <a class="btn primary" href={pool.back}>Done</a>
      {/snippet}
    </Finish>
  {:else}
    <Spread item={card} {from}>
      {#key card.id}
        {#if library.pictureOf(card)}<h2 dir="auto">{library.cueOf(card) || 'No reminder yet'}</h2>{/if}
        {#if card.note}<p class="soft" dir="auto">{card.note}</p>{/if}
        <Write said large bind:element value={item?.expression ?? ''} label="What they say" hint="optional" placeholder="As you hear it" onsave={write(card.id)} />
        <SavedParts />
        {#if item}<Takes {item} on="raised" />{/if}
        {#if sync.enabled && !done}<p class="soft small">Ask the speaker before saving their voice online.</p>{/if}
        {#if recorder.error}<p class="problem" role="alert">{recorder.error}</p>{/if}
      {/key}
    </Spread>
  {/if}

  {#snippet dock()}
    {#if !over && card}
      <div class="left">
        <button class="tool" disabled={!at} onclick={() => go(at - 1)}><Glyph name="previous" size={22} />Previous</button>
        <ImportSound class="tool" label="Import" onsound={async (sound, seconds) => { await library.addClip(await ready(), sound, 'imported', seconds); recorder.error = ''; }} />
      </div>
      <RecordDisc bind:this={mic} target={{ lessonId: card.lessonId, itemId: item?.id ?? null }} prepare={async () => { const itemId = await attempt(ready); return itemId ? { lessonId: card.lessonId, itemId } : undefined; }} onkeep={kept} label={clip ? 'Record another take' : 'Record'} />
      <div class="right">
        <button class="tool" disabled={!clip || recorder.busy} onclick={() => clip && player.tap(clip)}><Glyph name={playing ? 'stop' : 'play'} size={22} />{playing ? 'Stop' : 'Hear it'}</button>
        <button class={['tool', { ready: clip && !recorder.busy }]} onclick={() => go(at + 1)}>{#if at + 1 < list.length}<Glyph name="next" size={22} />Next{:else}<ArrowRight />Finish{/if}</button>
      </div>
    {/if}
  {/snippet}
</Session>

<style>
  h2 { font-size: clamp(1.5rem, 1.2rem + 1.2vw, 2.125rem); line-height: 1.12; letter-spacing: -0.03em; overflow-wrap: anywhere; }
  .problem { font-weight: 550; }
  .ready { background: var(--sunken); }
</style>
