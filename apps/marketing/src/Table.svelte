<script lang="ts">
  import Picture from './Picture.svelte';
  import type { PictureId } from './pictures';
  import { voice } from './voice.svelte';

  const rows = [['lime', 'glass'], ['sugar', 'spoon']] as const satisfies readonly (readonly PictureId[])[];
  const order: PictureId[] = rows.flat();

  let laid = $state(2);
  const full = $derived(laid === order.length);

  function add() {
    if (full) {
      laid = 2;
      voice.stop();
    } else laid++;
  }
</script>

<section aria-labelledby="table">
  <div class="text">
    <h2 id="table">Start with two.</h2>
    <p class="lead">Put two of your own photos between you, and ask what each one is called. Then they say one and you point to it. No need to speak yet. When both come easily, add a third.</p>
  </div>

  <!-- Every picture shares the width. A new one makes room for itself. -->
  <div class="table" role="group" aria-label="Pictures on the table" data-laid={laid}>
    {#each rows as row, r (r)}
      <div class="row">
        {#each row as id, i (id)}
          <div class={['panel', { away: r * 2 + i >= laid }]}><Picture {id} place="table:{id}" heard={voice.heard.has(id)} sizes="(min-width: 900px) min(62vh, 660px), min(62vw, 340px)" onpress={() => voice.play(id, `table:${id}`)} /></div>
        {/each}
      </div>
    {/each}
    <button type="button" class="next" onclick={add}>
      <span class="sign" aria-hidden="true">
        <svg viewBox="0 0 24 24">{#if full}<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 8.9M4.5 4.5v4.4h4.4" />{:else}<path d="M12 5v14M5 12h14" />{/if}</svg>
      </span>
      {full ? 'Back to two' : 'Add a picture'}
    </button>
  </div>
</section>

<style>
  .text {
    display: grid;
    gap: 20px;
    padding: var(--space) var(--edge) clamp(36px, 4.5vw, 64px);
  }

  .table { --tall: min(62vw, 340px); }
  .row { display: flex; height: var(--tall); transition: height var(--travel); }
  /* On a phone the third picture opens a second row, already as wide as the screen. */
  .table[data-laid='2'] .row:nth-child(2) { height: 0; }
  .row:nth-child(2) .panel:first-child { flex-grow: 1; }

  .panel :global(.label) { top: 6.5cqh; left: clamp(16px, 5cqw, 40px); font-size: clamp(24px, min(10.4cqw, 11.5cqh), 76px); }
  .panel :global(img) { top: 53%; }
  .panel :global(.disc) { bottom: clamp(12px, 5cqh, 32px); left: clamp(12px, 5cqw, 36px); width: clamp(44px, 13cqw, 68px); }

  .next {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    padding: 14px var(--edge);
    background: var(--sunken);
    font-size: 16px;
    font-weight: 500;
    transition: background-color var(--press);
  }
  .next:focus-visible { outline-offset: -7px; }
  .sign {
    display: grid;
    place-items: center;
    width: 48px;
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--ink);
    color: var(--paper);
    transition: scale var(--settle);
  }
  .sign svg { width: 22px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .next:active .sign { scale: 0.94; transition: scale var(--press); }
  @media (hover: hover) {
    .next:hover { background: #ddd7c9; }
    .next:hover:not(:active) .sign { scale: 1.08; }
  }

  @media (min-width: 900px) {
    .text { grid-template-columns: 1fr minmax(0, 27em); align-items: last baseline; column-gap: 64px; }
    .table { display: flex; height: clamp(360px, 62svh, 660px); }
    .row { display: contents; }
    .row:nth-child(2) .panel.away { flex-grow: 0; }
    .next {
      flex: 0 0 clamp(132px, 11vw, 176px);
      flex-direction: column;
      justify-content: center;
      padding: 0 12px;
      text-align: center;
    }
    .sign { width: 64px; }
    .sign svg { width: 26px; }
  }
</style>
