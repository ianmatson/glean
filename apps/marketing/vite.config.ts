import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [svelte()],
  server: { port: 5174, strictPort: true },
  // Its cross-origin header, which the published site doesn't send, makes Safari load the font twice.
  preview: { port: 4174, strictPort: true, cors: false },
  build: { target: 'es2022' },
  test: { include: ['tests/*.test.ts'] },
});
