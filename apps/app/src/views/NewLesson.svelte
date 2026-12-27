<script lang="ts">
  import Start from '../components/Start.svelte';
  import type { Language } from '../lib/types';

  let { language }: { language: Language } = $props();
</script>

<main class="wrap">
  <h1 tabindex="-1">Where would you like to start?</h1>
  <p class="lead">Pick a starting point for {language.name}. You can edit any of these lessons.</p>
  <Start {language} />
</main>

<style>
  main { padding-block: clamp(20px, var(--short) * 0.04, 44px) 120px; }
  .lead { max-width: 52ch; margin: 10px 0 28px; color: var(--ink-2); }
</style>
