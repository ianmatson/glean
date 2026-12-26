<script lang="ts">
  import { ImagePlus } from '@lucide/svelte';
  import { preparePicture } from '../lib/files';
  import { library } from '../lib/library.svelte';
  import { attempt } from '../lib/notice.svelte';

  interface Props { lessonId: string; label: string; main?: boolean; many?: boolean; onTable?: boolean; onadded?: (id: string) => void }
  let { lessonId, label, main = false, many = false, onTable = false, onadded }: Props = $props();
  let working = $state(false);

  async function add(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    const files = [...(input.files ?? [])];
    input.value = '';
    working = true;
    for (const file of files) {
      const id = await attempt(async () => library.addItem(lessonId, { image: await preparePicture(file), onTable }));
      if (id) onadded?.(id);
    }
    working = false;
  }
</script>

<label class={['btn', { main }]} aria-busy={working}>
  <ImagePlus size={21} />{working ? 'Adding…' : label}
  <input class="hidden" type="file" accept="image/*" multiple={many} disabled={working} onchange={add} />
</label>

<style>label { position: relative; }</style>
