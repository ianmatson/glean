<script lang="ts">
  let { name, alt }: { name: string; alt: string } = $props();
</script>

<!-- Captured from the running app by scripts/capture.js -->
<picture>
  <source media="(max-width: 600px)" srcset="/screens/{name}-phone.jpg" width="780" height="1560" />
  <img src="/screens/{name}-tablet.jpg" {alt} width="1536" height="1152" loading="lazy" />
</picture>

<style>
  picture { display: block; padding: 10px; border: 1.5px solid var(--ink); border-radius: 22px; }
  img { width: 100%; border-radius: 12px; }
  @media (max-width: 600px) { picture { max-width: 310px; border-radius: 34px; } img { border-radius: 24px; } }
</style>
