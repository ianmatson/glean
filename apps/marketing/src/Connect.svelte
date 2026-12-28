<script lang="ts">
  import { guide, providers } from '../../../packages/connection-guide/copy';
  import { APP_URL } from './app-url';
  import Copy from './Copy.svelte';

  let { app }: { app: string } = $props();

  let address = $state<HTMLElement>();
  let prompt = $state<HTMLElement>();
</script>

<!-- What you could ask, beside how to get there. -->
<section id="connect" aria-labelledby="chat">
  <div class="ask">
    <div class="text">
      <h2 id="chat">{guide.siteHeading}</h2>
      <p class="lead">{guide.siteIntro}</p>
    </div>
    <div class="try">
      <p class="label">{guide.tryLabel}</p>
      <p class="prompt" bind:this={prompt}>{guide.tryPrompt}</p>
      <Copy from={prompt} label={guide.copyPrompt} />
    </div>
  </div>

  <div class="setup">
    <h3>{guide.setupHeading}</h3>
    <p class="fact">{guide.permissions}</p>

    <p class="label">{guide.addressLabel}</p>
    <div class="line">
      <!-- Always the published address: another app can't reach a local copy. -->
      <p class="address" translate="no" bind:this={address}>{APP_URL}api/mcp</p>
      <Copy from={address} label={guide.copyAddress} />
    </div>

    <div class="apps" role="group" aria-label={guide.chooseApp}>
      {#each providers as { id, name, steps, link } (id)}
        <details>
          <summary>
            {name}
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /><path class="up" d="M12 5v14" /></svg>
          </summary>
          <div class="how">
            <ol>
              {#each steps as step (step)}<li>{step}</li>{/each}
            </ol>
            <!-- In a new tab, so the steps stay open here. -->
            {#if link}<a class="pill" href={link.href} target="_blank" rel="noreferrer">{link.label}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 16 16.5 7.5M9 7h8v8" /></svg></a>{/if}
          </div>
        </details>
      {/each}
    </div>

    <p class="fact">{guide.sync}</p>
    <a class="manage" href="{app}#/connections">{guide.appLink}</a>
  </div>
</section>

<style>
  section { display: grid; }

  .ask {
    display: grid;
    align-content: start;
    gap: clamp(52px, 6vw, 96px);
    padding: var(--space) var(--edge) clamp(64px, 8vw, 104px);
    background: var(--ink);
    color: var(--paper);
  }
  .text { display: grid; gap: 24px; }
  .lead { max-width: 27em; color: rgb(243 240 232 / 0.76); }
  .label { font-size: clamp(15px, 1vw, 19px); }
  .ask .label { color: rgb(243 240 232 / 0.76); }
  .prompt { max-width: 19em; margin: 10px 0 26px; font-size: clamp(24px, 4.2vw, 34px); letter-spacing: -0.015em; line-height: 1.4; }
  .ask :global(.pill) { background: rgb(243 240 232 / 0.14); }
  .ask :global(.pill:focus-visible) { outline-color: var(--paper); }
  @media (hover: hover) { .ask :global(.pill:hover) { background: rgb(243 240 232 / 0.22); } }

  .setup {
    min-width: 0;
    padding: clamp(56px, 12vw, 88px) var(--edge);
    background: var(--raised);
  }
  h3 { font-size: clamp(24px, 2.2vw, 32px); letter-spacing: -0.025em; }
  .fact { max-width: 34em; color: var(--ink-2); line-height: 1.5; }
  h3 + .fact { margin-top: 12px; }

  .setup .label { margin-top: 36px; color: var(--ink-2); }
  .line { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px 20px; margin-top: 4px; }
  /* Pressing it anywhere selects all of it. */
  .address { font-size: clamp(16px, min(4.7vw, 1.55vw + 9px), 23px); font-weight: 600; letter-spacing: -0.015em; line-height: 1.4; overflow-wrap: anywhere; -webkit-user-select: all; user-select: all; }

  .apps { margin: 32px 0 28px; border-top: 2px solid; }
  details { border-bottom: 1px solid rgb(28 26 24 / 0.18); }
  summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 64px;
    border-radius: 4px;
    font-size: 20px;
    font-weight: 600;
    letter-spacing: -0.015em;
    line-height: 1.25;
    list-style: none;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
  }
  summary::-webkit-details-marker { display: none; }
  svg { flex: none; width: 24px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .up { transform-origin: center; transition: scale var(--settle); }
  details[open] .up { scale: 1 0; }

  .how { padding: 2px 0 28px; }
  ol { display: grid; gap: 12px; max-width: 34em; margin: 0; padding: 0; list-style: none; counter-reset: step; }
  li { position: relative; padding-left: 32px; counter-increment: step; text-wrap: pretty; }
  li::before { content: counter(step); position: absolute; left: 0; font-weight: 600; }
  .how .pill { gap: 6px; margin: 22px 0 0 32px; padding-right: 18px; }
  .how .pill svg { width: 20px; }

  .manage { display: inline-block; margin: 10px -10px 0; padding: 10px; border-radius: 8px; font-weight: 500; text-decoration: underline 1.5px; text-underline-offset: 4px; }

  @media (min-width: 900px) {
    section { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
    .ask { padding: clamp(72px, 7.4vw, 120px) clamp(32px, 4.4vw, 72px) clamp(72px, 7.4vw, 120px) var(--edge); }
    .prompt { font-size: clamp(26px, 2.6vw, 42px); }
    .setup { padding: clamp(72px, 7.4vw, 120px) var(--edge) clamp(72px, 7.4vw, 120px) clamp(32px, 4.4vw, 72px); }
  }
</style>
