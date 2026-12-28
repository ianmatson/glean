<script lang="ts">
  import { ArrowRight } from '@lucide/svelte';
  import { guide } from '../../../../packages/connection-guide/copy';
  import Front from '../components/Front.svelte';
  import Photo from '../components/Photo.svelte';
  import Rescue from '../components/Rescue.svelte';
  import SyncHere from '../components/SyncHere.svelte';
  import { immerseCopy } from '../lib/immerse-copy';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';
  import { prefs } from '../lib/prefs.svelte';
  import { router } from '../lib/route.svelte';
  import { SAMPLE_PICTURES } from '../lib/sample';

  let name = $state('');
  let field = $state<HTMLInputElement>();

  async function begin(event: SubmitEvent) {
    event.preventDefault();
    if (!name.trim()) return field?.focus();
    await attempt(() => router.turn(async () => {
      router.refine('#/');
      prefs.set({ language: await library.createLanguage(name) });
    }));
  }
</script>

<Front>
  <h1 tabindex="-1"><label for="language">Which language are you learning?</label></h1>
  <p class="lead">You can add more languages later.</p>
  <form onsubmit={begin}>
    <div class="entry"><input id="language" bind:this={field} bind:value={name} maxlength="100" autocomplete="off" placeholder="Language name" /><button class="btn primary">Begin<ArrowRight /></button></div>
  </form>
  <a class="sample" href="#/sample">
    <span class="stack" aria-hidden="true">{#each SAMPLE_PICTURES as { item, media }, i (item)}<span class="one" data-keep="item-{item}" style:--n={i}><Photo {media} alt="" /></span>{/each}</span>
    <span><b>Try a sample lesson</b><span class="soft small">Six everyday things in Indonesian</span></span>
  </a>
  <SyncHere />
  {#snippet foot()}<div class="ways"><a href="#/import">{immerseCopy.title}</a><a href="#/settings">Restore a backup</a><a href="#/connections">{guide.footerLink}</a></div>{/snippet}
</Front>
<div class="wrap rescue"><Rescue /></div>

<style>
  .sample { display: flex; align-items: center; justify-self: start; gap: 18px; padding: 6px 16px 6px 0; border-radius: 24px; text-decoration: none; line-height: 1.35; }
  .sample > span:last-child { display: grid; }
  .stack { display: flex; }
  .one { width: 58px; height: 58px; border-radius: 50%; overflow: hidden; background: var(--sunken); outline: 3px solid var(--paper); transition: transform 0.42s var(--settle); }
  .one + .one { margin-left: -18px; }
  @media (hover: hover) { .sample:hover b { text-decoration: underline; text-underline-offset: 0.2em; text-decoration-thickness: 1px; } .sample:hover .one { transform: translateX(calc((var(--n) - 1) * 5px)); } }
  .ways { display: flex; flex-wrap: wrap; gap: 0 28px; }
  .rescue { padding-bottom: 24px; }
  .rescue:not(:has(section)) { display: none; }
  @media (max-width: 480px) { .one { width: 50px; height: 50px; } }
</style>
