<script lang="ts">
  import type { Lesson } from '../lib/types';
  import Routine from './Routine.svelte';
  import Story from './Story.svelte';
  import Words from './Words.svelte';

  let { lesson }: { lesson: Lesson } = $props();
</script>

{#if lesson.level === 'stories'}<Story {lesson} />
{:else if lesson.level === 'routines'}<Routine {lesson} />
{:else}<Words {lesson} />{/if}
