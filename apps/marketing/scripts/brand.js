// Redraws the PNG icons from public/icon.svg and the social card from the site.
// Run `npm run build -w @glean/marketing` and `npm run preview -w @glean/marketing`
// first, then `node scripts/brand.js` here. Uses the installed Chrome.
import { copyFileSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const here = (path) => new URL(path, import.meta.url).pathname;
const site = here('../public/');
const app = here('../../app/public/');
copyFileSync(`${site}icon.svg`, `${app}icon.svg`);
const icon = readFileSync(`${site}icon.svg`, 'utf8');
const browser = await chromium.launch({ channel: 'chrome' });

for (const [size, folders] of [[180, [site, app]], [192, [app]], [512, [app]]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${icon}`);
  for (const folder of folders) await page.screenshot({ path: `${folder}icon-${size}.png` });
  await page.close();
}

const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto('http://localhost:4174');
await page.evaluate(() => {
  const dial = document.querySelector('.instrument .dial').cloneNode(true);
  const logo = document.querySelector('.logo').cloneNode(true);
  // Stopped part-way through, as it looks while a voice plays.
  dial.querySelector('.disc').insertAdjacentHTML('afterend', '<path d="M50 50V1.5" style="stroke:var(--play);stroke-width:1.4" transform="rotate(152 50 50)" />');
  const words = document.createElement('h1');
  words.textContent = 'Learn a language from the person in front of you';
  document.body.replaceChildren(logo, words, dial);
});
await page.addStyleTag({ content: `
  body { position: relative; height: 630px; overflow: hidden; }
  .logo { position: absolute; left: 56px; top: 44px; font-size: 52px !important; gap: 14px !important; }
  .logo span { width: 82px !important; height: 74px !important; }
  h1 { position: absolute; left: 56px; bottom: 56px; width: 520px; font-size: 66px; }
  .dial { position: absolute; right: -8px; top: -14px; width: 658px !important; }
` });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: `${site}share.jpg`, type: 'jpeg', quality: 90 });
await browser.close();
