// Writes the rendered page into dist/index.html, so it reads without JavaScript.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const { page } = await import(new URL('.prerender/prerender.js', root));
const file = new URL('dist/index.html', root);
const html = readFileSync(file, 'utf8');
if (!html.includes('<!--page-->')) throw new Error('dist/index.html has no <!--page--> marker');
const body = await page();
writeFileSync(file, html.replace('<!--page-->', () => body));
rmSync(new URL('.prerender/', root), { recursive: true });
