<script lang="ts">
  import Start from '../components/Start.svelte';
  import type { Language } from '../lib/types';

  let { language }: { language: Language } = $props();
</script>

<main class="wrap">
  <h1 tabindex="-1">Where would you like to start?</h1>
  <p class="lead">A lesson in {language.name}. Everything here can be changed later, and nothing has to be finished first.</p>
  <Start {language} />
</main>

<style>
  main { padding-block: clamp(20px, 4vh, 44px) 120px; }
  .lead { max-width: 52ch; margin: 10px 0 28px; color: var(--ink-2); }
</style>
