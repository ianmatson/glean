<script lang="ts">
  import { ChevronDown, Plus } from '@lucide/svelte';
  import { languagesInOrder } from '../lib/current.svelte';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import { prefs } from '../lib/prefs.svelte';
  import { router } from '../lib/route.svelte';
  import type { Language } from '../lib/types';
  import Menu from './Menu.svelte';
  import Sheet from './Sheet.svelte';

  /** The language's name, which is also how to change to another. */
  let { language, small = false }: { language: Language; small?: boolean } = $props();
  let adding = $state(false);
  let name = $state('');

  async function add() {
    if (!name.trim()) return;
    await attempt(() => router.turn(async () => prefs.set({ language: await library.createLanguage(name) })));
    name = '';
  }
</script>

<Menu class={small ? 'btn small' : 'language'} align={small ? 'end' : 'start'} aria-label="{language.name}, change language">
  {#snippet trigger()}<span class="name">{language.name}</span>{#if small}<ChevronDown />{:else}<span class="open"><ChevronDown /></span>{/if}{/snippet}
  {#snippet children(close)}
    {#each languagesInOrder() as entry (entry.id)}
      {const count = $derived(library.lessonsOf(entry.id).length)}
      <button role="menuitemradio" aria-checked={entry.id === language.id} onclick={() => { close(); if (entry.id !== language.id) void router.turn(() => prefs.set({ language: entry.id })); }}>
        <span>{entry.name}<small>{entry.sample ? 'Sample' : `${count} ${count === 1 ? 'lesson' : 'lessons'}`}</small></span>
      </button>
    {/each}
    <hr />
    <button role="menuitem" onclick={() => { close(); adding = true; }}><Plus />Add a language</button>
  {/snippet}
</Menu>

{#if adding}
  <Sheet title="Add a language" onclose={() => (adding = false)}>
    {#snippet children(close)}
      <form id="add-language" onsubmit={(event) => { event.preventDefault(); void add().then(close); }}>
        <!-- svelte-ignore a11y_autofocus -->
        <label class="field"><span>Name</span><input bind:value={name} maxlength="100" autocomplete="off" autofocus placeholder="Any language, by any name" /></label>
      </form>
    {/snippet}
    {#snippet foot()}<button class="btn primary" form="add-language" disabled={!name.trim()}>Add</button>{/snippet}
  </Sheet>
{/if}

<style>
  :global(.language) { display: inline-flex; align-items: center; gap: 0.18em; max-width: 100%; margin-left: -0.06em; padding: 0.04em 0.1em 0.08em 0.06em; border-radius: 0.24em; font: inherit; letter-spacing: inherit; text-align: left; }
  .name { overflow-wrap: anywhere; }
  .open { display: grid; place-items: center; flex: none; width: 40px; height: 40px; border-radius: 50%; background: var(--sunken); transition: background-color 0.14s ease-out; }
  @media (hover: hover) { :global(.language:hover) .open { background: var(--pressed); } }
</style>
