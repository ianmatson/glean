<script lang="ts">
  let { name, alt }: { name: string; alt: string } = $props();
</script>

<!-- Captured from the running app by scripts/capture.js -->
<picture>
  <source media="(max-width: 600px)" srcset="/screens/{name}-phone.jpg" width="780" height="1560" />
  <img src="/screens/{name}-tablet.jpg" {alt} width="1536" height="1152" loading="lazy" />
</picture>

<style>
  img { width: 100%; border-radius: 14px; box-shadow: 0 0 0 8px var(--frame, var(--ink)), 0 26px 50px -18px rgb(10 44 34 / 0.55); }
  picture { display: block; padding: 8px; }
  @media (max-width: 600px) { picture { max-width: 300px; margin-inline: auto; } img { border-radius: 24px; } }
</style>
