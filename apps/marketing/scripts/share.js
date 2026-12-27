// Draws the picture that links to the site show: public/share.jpg, 1200 by 630.
// It is the first screen itself, so run it after the page changes:
//   npm run build && node scripts/share.js && npm run build
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await preview({ root, preview: { port: 4180, strictPort: true } });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' });
  await page.goto('http://localhost:4180/');
  await page.addStyleTag({ content: `
    :root { --header: 0px; --edge: 64px; }
    header { position: absolute; z-index: 2; top: 56px; height: auto !important; }
    header .pill, .hero .actions, .hero .note { display: none !important; }
    header .home { width: 132px !important; }
    .hero { height: 630px !important; }
    /* The wordmark never sits on a photograph, so its corner is plain paper. */
    .hero picture img { mask-image: linear-gradient(90deg, transparent 12%, #000 46%) !important; }
    .hero .words { padding-top: 76px !important; }
    .hero h1 { font-size: 65px !important; }
    .hero .words > p { font-size: 23px !important; max-width: 21em !important; }
  ` });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.querySelectorAll('.hero img')].map((image) => image.decode()));
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${root}/public/share.jpg`, type: 'jpeg', quality: 88 });
} finally {
  await browser.close();
  await server.close();
}
