<script lang="ts">
  import Plus from '@lucide/svelte/icons/plus';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import Shuffle from '@lucide/svelte/icons/shuffle';
  import { flip } from 'svelte/animate';
  import { backOut } from 'svelte/easing';
  import { prefersReducedMotion } from 'svelte/motion';

  const all = [
    { id: 'cat', name: 'Cat', tilt: -2 }, { id: 'dog', name: 'Dog', tilt: 1.5 }, { id: 'bird', name: 'Bird', tilt: -1 },
    { id: 'chicken', name: 'Rooster', tilt: 2 }, { id: 'cow', name: 'Cow', tilt: -1.5 }, { id: 'goat', name: 'Goat', tilt: 1 },
  ];
  let table = $state.raw(all.slice(0, 2));
  let pointed = $state<string | null>(null);
  const still = $derived(prefersReducedMotion.current);
  const coach = $derived(
    table.length === 2 ? 'Two pictures. Your helper names them, and you listen.'
    : table.length < 6 ? 'Now they say one, and you point to it.'
    : 'Six, a few minutes later. Mix them up and go again.',
  );

  function add() {
    const next = all.find((animal) => !table.includes(animal));
    if (next) table = [...table, next];
    pointed = null;
  }
  function mix() {
    const before = table;
    do table = before.toSorted(() => Math.random() - 0.5); while (table.every((animal, i) => animal === before[i]));
    pointed = null;
  }
  const deal = (_node: Element) => ({ duration: still ? 0 : 450, easing: backOut, css: (t: number, u: number) => `opacity:${Math.min(1, t * 2)};translate:0 ${u * 120}px;scale:${0.8 + t * 0.2}` });
</script>

<div class="demo" role="group" aria-label="Try the table">
  <p class="coach" aria-live="polite">{coach}</p>
  <ul class={{ pair: table.length === 2, four: table.length === 4 }}>
    {#each table as animal (animal.id)}
      <li animate:flip={{ duration: still ? 0 : 380 }} in:deal>
        <button class={{ pointed: pointed === animal.id }} aria-pressed={pointed === animal.id} style:--tilt="{animal.tilt}deg" onclick={() => (pointed = pointed === animal.id ? null : animal.id)}>
          <img src="/animals/{animal.id}.jpg" alt={animal.name} width="480" height="480" />
        </button>
      </li>
    {/each}
  </ul>
  <div class="tools">
    {#if table.length < 6}<button class="btn main" onclick={add}><Plus size={21} />Add a picture</button>
    {:else}<button class="btn main" onclick={() => { table = all.slice(0, 2); pointed = null; }}><RotateCcw size={20} />Start over</button>{/if}
    <button class="btn" onclick={mix}><Shuffle size={20} />Mix up</button>
  </div>
</div>

<style>
  .demo { display: grid; gap: 20px; justify-items: center; }
  .coach { min-height: 3.1em; display: grid; align-content: end; max-width: 25em; text-align: center; font: 700 1.2rem/1.4 var(--words); }
  ul { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: clamp(12px, 1.6vw, 22px); width: 100%; align-content: center; }
  li { grid-column: span 2; }
  .pair li { grid-column: span 3; }
  .four { width: 78%; }
  .four li { grid-column: span 3; }
  li button { display: block; width: 100%; padding: clamp(6px, 0.7vw, 10px); border: 0; border-radius: 4px; background: #fff; cursor: pointer; rotate: var(--tilt); box-shadow: 0 2px 0 rgb(10 44 34 / 0.18), 0 14px 28px -10px rgb(10 44 34 / 0.5); transition: rotate 0.2s, scale 0.2s, box-shadow 0.2s; touch-action: manipulation; }
  li img { width: 100%; aspect-ratio: 1; object-fit: cover; object-position: 50% 30%; border-radius: 2px; }
  .pair img { aspect-ratio: 4 / 5; }
  li .pointed { rotate: 0deg; scale: 1.03; box-shadow: 0 0 0 5px var(--leaf), 0 16px 30px -8px rgb(10 44 34 / 0.55); }
  li button:focus-visible { outline: 4px solid var(--leaf); outline-offset: 5px; }
  .tools { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
  @media (max-width: 480px) { li { grid-column: span 3; } .four { width: 100%; } ul:not(.pair) li { max-height: none; } }
</style>
