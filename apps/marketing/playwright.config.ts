import { defineConfig } from '@playwright/test';

// Uses the installed Chrome. To check Safari's engine too, by touch, add it with
// `npx playwright install webkit` and run `GLEAN_BROWSER=webkit npm run test:e2e`.
const webkit = process.env.GLEAN_BROWSER === 'webkit';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  timeout: 20_000,
  expect: { timeout: 5_000 },
  use: { baseURL: 'http://localhost:4174', ...(webkit ? { browserName: 'webkit', hasTouch: true } : { channel: 'chrome' }) },
  webServer: { command: 'npx vite preview', port: 4174, reuseExistingServer: true },
});
