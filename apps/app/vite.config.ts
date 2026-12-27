import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, type Plugin } from 'vitest/config';

/** Everything the built app may load. Nothing outside its own origin. */
const CSP = [
  "default-src 'self'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob: data:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/**
 * Writes dist/sw.js after the build with the exact list of files that were
 * emitted, so one visit is enough to run every screen without a connection.
 */
function offline(): Plugin {
  let root = '';
  let outDir = '';
  return {
    name: 'glean-offline',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = join(config.root, config.build.outDir);
    },
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
    ],
    closeBundle() {
      const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
        .filter((file) => !/(^|\/)(sw\.js|\.[^/]*|_headers|_redirects)$/.test(file) && !file.endsWith('.map'))
        .sort();
      const hash = createHash('sha256');
      for (const file of files) hash.update(relative(outDir, file)).update(readFileSync(file));
      const template = readFileSync(join(root, 'src/sw.js'), 'utf8');
      hash.update(template);
      // Hosts often redirect /index.html to /, and a redirected response can't
      // answer a navigation, so the page is stored under / only.
      const urls = files.map((file) => '/' + relative(outDir, file).replaceAll('\\', '/')).map((url) => (url === '/index.html' ? '/' : url));
      writeFileSync(
        join(outDir, 'sw.js'),
        template.replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12))).replace('__FILES__', JSON.stringify(urls)),
      );
    },
  };
}

/** The account API runs beside this one: `npm run dev:api`. It checks the host it was asked on, so that stays as it is. */
const localApi = { target: 'http://127.0.0.1:8787', changeOrigin: false };
const proxy = { '/api': localApi, '/.well-known': localApi };

export default defineConfig({
  plugins: [svelte(), offline()],
  resolve: process.env.VITEST ? { conditions: ['browser'] } : {},
  server: { port: 5173, strictPort: true, proxy },
  // Not the dev port: the built app's service worker would take over dev too.
  preview: { port: 4173, strictPort: true, proxy },
  build: { target: 'es2022' },
  test: { include: ['tests/unit/**/*.test.ts'], setupFiles: ['tests/unit/setup.ts'] },
});
