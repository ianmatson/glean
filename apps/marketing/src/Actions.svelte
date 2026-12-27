<script lang="ts">
  let { app }: { app: string } = $props();
</script>

<p class="actions">
  <a class="pill first" href={app}>Start a lesson</a>
  <a class="pill" href="{app}#/sample">Try a sample lesson</a>
</p>

<style>
  .actions { display: flex; flex-wrap: wrap; gap: 8px; }
  @media (max-width: 420px) {
    .pill { padding: 0 18px; font-size: 15px; }
  }
</style>
