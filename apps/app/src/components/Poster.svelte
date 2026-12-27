<script lang="ts" module>
  // Flat discs, halves, quarters and bars, two to five at a time. One for each
  // starting idea, and shared out among lessons that have no pictures yet.
  type Fill = 'sand' | 'sea' | 'clay' | 'mist' | 'gold' | 'ink' | 'raised';
  type Shape =
    | ['disc', Fill, number, number, number]
    /** Half a disc: centre, radius, and the way its flat side has turned. */
    | ['half', Fill, number, number, number, number]
    | ['quarter', Fill, number, number, number, number]
    | ['bar', Fill, number, number, number, number, number?];

  const ART: Record<string, [Fill, ...Shape[]]> = {
    reach: ['sand', ['bar', 'clay', 0, 226, 400, 74], ['half', 'ink', 168, 146, 80, 180], ['quarter', 'ink', 248, 146, 44, 90], ['disc', 'gold', 312, 92, 40]],
    phrases: ['mist', ['disc', 'sea', 150, 126, 76], ['bar', 'sea', 74, 126, 76, 76], ['disc', 'ink', 278, 198, 50], ['bar', 'ink', 278, 198, 50, 50]],
    people: ['clay', ['half', 'ink', 128, 300, 96, 0], ['disc', 'ink', 128, 148, 40], ['half', 'sand', 272, 300, 74, 0], ['disc', 'sand', 272, 184, 32]],
    food: ['sea', ['disc', 'raised', 200, 150, 114], ['half', 'gold', 212, 144, 66, 28], ['disc', 'clay', 152, 184, 19], ['disc', 'ink', 246, 206, 11]],
    drink: ['clay', ['bar', 'raised', 186, 0, 28, 132], ['half', 'ink', 200, 132, 104, 180], ['bar', 'ink', 128, 252, 144, 16, 8]],
    morning: ['mist', ['half', 'gold', 200, 196, 104, 0], ['bar', 'ink', 0, 196, 400, 20], ['bar', 'sea', 0, 216, 400, 84]],
    visitor: ['sea', ['bar', 'ink', 132, 128, 136, 172], ['half', 'ink', 200, 128.5, 68, 0], ['disc', 'gold', 240, 206, 11]],
    journey: ['sand', ['quarter', 'ink', 200, 300, 130, 270], ['quarter', 'sand', 200, 300, 72, 270], ['quarter', 'ink', 199.5, 98, 130, 90], ['quarter', 'sand', 199.5, 98, 72, 90], ['disc', 'clay', 300.5, 58, 29]],
    yesterday: ['ink', ['half', 'sand', 88, 150, 46, 90], ['disc', 'sand', 200, 150, 46], ['half', 'gold', 312, 150, 46, 270]],
    photo: ['sand', ['bar', 'raised', 84, 44, 232, 212, 6], ['bar', 'sea', 102, 62, 196, 146], ['half', 'ink', 236, 208, 58, 0], ['disc', 'clay', 150, 106, 22]],
    young: ['mist', ['disc', 'clay', 248, 150, 104], ['disc', 'ink', 98, 216, 38]],
    known: ['clay', ['half', 'ink', 200, 240, 172, 0], ['half', 'clay', 200, 240, 124, 0], ['half', 'sand', 200, 240, 78, 0]],
  };
  const NAMES = Object.keys(ART);

  /** Always the same poster for the same lesson. */
  function artFor(key: string) {
    if (ART[key]) return ART[key];
    let sum = 0;
    for (const letter of key) sum = (sum * 31 + letter.charCodeAt(0)) >>> 0;
    return ART[NAMES[sum % NAMES.length]!]!;
  }
  const point = (x: number, y: number, r: number, degrees: number) => {
    const angle = (degrees * Math.PI) / 180;
    return `${(x + r * Math.cos(angle)).toFixed(2)} ${(y + r * Math.sin(angle)).toFixed(2)}`;
  };
  const wedge = (x: number, y: number, r: number, from: number, sweep: number) =>
    sweep === 180 ? `M${point(x, y, r, from)}A${r} ${r} 0 0 1 ${point(x, y, r, from + 180)}Z` : `M${x} ${y}L${point(x, y, r, from)}A${r} ${r} 0 0 1 ${point(x, y, r, from + sweep)}Z`;
</script>

<script lang="ts">
  let { of }: { of: string } = $props();
  const art = $derived(artFor(of));
  const shapes = $derived(art.slice(1) as Shape[]);
</script>

<svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true" style:background="var(--{art[0]})">
  {#each shapes as shape, i (i)}
    {#if shape[0] === 'disc'}<circle cx={shape[2]} cy={shape[3]} r={shape[4]} fill="var(--{shape[1]})" />
    {:else if shape[0] === 'half'}<path d={wedge(shape[2], shape[3], shape[4], 180 + shape[5], 180)} fill="var(--{shape[1]})" />
    {:else if shape[0] === 'quarter'}<path d={wedge(shape[2], shape[3], shape[4], 270 + shape[5], 90)} fill="var(--{shape[1]})" />
    {:else}<rect x={shape[2]} y={shape[3]} width={shape[4]} height={shape[5]} rx={shape[6] ?? 0} fill="var(--{shape[1]})" />{/if}
  {/each}
</svg>

<style>
  svg { width: 100%; height: 100%; }
</style>
