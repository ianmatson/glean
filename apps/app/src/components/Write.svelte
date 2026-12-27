<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { Pencil } from '@lucide/svelte';
  import { grow } from '../lib/grow';

  /**
   * A field that saves as someone writes, and never loses the last few letters.
   * It keeps the `onsave` it was made with, so put it in a `{#key}` for the
   * thing it writes to. Otherwise the end of one word could land on the next.
   */
  let { value, label, hint = '', placeholder = '', said = false, large = false, lines = 1, maxlength = 500, hideLabel = false, bare = false, oninput: typed, onsave, onenter, element = $bindable() }: {
    value: string; label: string; hint?: string; placeholder?: string; said?: boolean; large?: boolean; lines?: number; maxlength?: number; hideLabel?: boolean;
    /** Set like a title, until someone goes to change it. */
    bare?: boolean;
    oninput?: (value: string) => void; onsave: (value: string) => void; onenter?: () => void; element?: HTMLTextAreaElement;
  } = $props();
  const keep = untrack(() => onsave);
  let draft = $state(untrack(() => value));
  /** The text last handed over to be saved, or taken from what's stored. */
  let settled = untrack(() => value);
  /** Handed over, and not back yet. */
  let sent: string[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  // A save can take a moment to come back, and by then there may be more
  // letters. What's typed here only gives way to a change made somewhere else.
  $effect.pre(() => {
    const theirs = value;
    untrack(() => {
      const mine = sent.lastIndexOf(theirs);
      if (mine >= 0) sent = sent.slice(mine + 1);
      else if (draft === settled) draft = settled = theirs;
    });
  });

  function save() {
    clearTimeout(timer);
    timer = undefined;
    if (draft === value && draft === settled) return;
    sent.push((settled = draft));
    keep(draft);
  }
  function finish() {
    draft = draft.trim();
    save();
  }
  function change() {
    typed?.(draft);
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  }
  onDestroy(() => timer && finish());
</script>

<label class={['field', { voiced: said, large, bare, long: value.length > 110 }]}>
  <span class={{ hidden: hideLabel }}>{label}{#if hint}{' '}<span class="hint">{hint}</span>{/if}</span>
  <textarea
    bind:this={element} {@attach grow(draft)} bind:value={draft} class={{ said }} rows={lines} {maxlength} {placeholder} dir="auto" autocapitalize={said ? 'off' : undefined} autocomplete="off" spellcheck={said ? 'false' : undefined}
    oninput={change} onblur={finish}
    onkeydown={(event) => { if (event.key === 'Enter' && lines === 1 && !event.isComposing) { event.preventDefault(); finish(); if (onenter) onenter(); else event.currentTarget.blur(); } }}
  ></textarea>
  {#if bare}<span class="pencil" aria-hidden="true"><Pencil size={18} /></span>{/if}
</label>

<style>
  textarea { min-height: 52px; field-sizing: content; max-height: calc(var(--short) * 0.4); resize: none; }
  .hint { font-weight: 400; color: var(--ink-2); }
  .voiced textarea { font-size: 1.375rem; line-height: 1.35; padding-block: 10px; }
  .bare { position: relative; }
  .bare textarea { width: calc(100% + 32px); max-width: none; margin-inline: -16px; padding: 4px 16px 10px; border-radius: 20px; background: transparent; box-shadow: none; font-size: clamp(2.25rem, 1.4rem + 3.6vw, 4.5rem) !important; line-height: 1.08 !important; letter-spacing: -0.01em; }
  .bare textarea { padding-right: 40px; }
  .pencil { position: absolute; right: -4px; top: 14px; color: var(--ink-2); opacity: 0.6; pointer-events: none; }
  .bare:has(textarea:focus-visible) .pencil { opacity: 0; }
  .bare textarea::placeholder { font-size: 0.6em; }
  .bare textarea:focus-visible { background: var(--raised); }
  @media (hover: hover) { .bare textarea:hover:not(:focus-visible) { background: rgb(28 26 24 / 0.04); } }
  .large textarea { font-size: clamp(1.75rem, 1.4rem + 1.6vw, 2.5rem); line-height: 1.2; padding: 14px 20px; border-radius: 20px; }
  /* A whole passage is for reading, not for glancing at. */
  .long:is(.bare, .large) textarea { font-size: clamp(1.375rem, 1.24rem + 0.6vw, 1.625rem) !important; line-height: 1.45 !important; letter-spacing: 0; }
</style>
