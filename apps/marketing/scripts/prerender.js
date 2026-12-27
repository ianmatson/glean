// Writes the rendered page into dist/index.html, so it reads without JavaScript,
// and asks for the text font early, so the headline doesn't change as it loads.
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const { page } = await import(new URL('.prerender/prerender.js', root));
const file = new URL('dist/index.html', root);
const html = readFileSync(file, 'utf8');
if (!html.includes('<!--page-->')) throw new Error('dist/index.html has no <!--page--> marker');

const font = readdirSync(new URL('dist/assets/', root)).find((name) => /^hanken-grotesk-latin-wght-normal-.+\.woff2$/.test(name));
if (!font) throw new Error('The text font is missing from dist/assets');
const preload = `    <link rel="preload" href="/assets/${font}" as="font" type="font/woff2" crossorigin />\n  </head>`;

const body = await page();
writeFileSync(file, html.replace('  </head>', () => preload).replace('<!--page-->', () => body));
rmSync(new URL('.prerender/', root), { recursive: true });
