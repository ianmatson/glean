import { defineConfig, devices } from '@playwright/test';

// Uses the installed Chrome. Add WebKit with `npx playwright install webkit`
// and run `npm run test:e2e -- --project=webkit`.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 25_000,
  expect: { timeout: 6_000 },
  use: { baseURL: 'http://localhost:4173', actionTimeout: 6_000 },
  webServer: { command: 'npx vite preview', port: 4173, reuseExistingServer: true },
  projects: [
    { name: 'tablet', use: { channel: 'chrome', viewport: { width: 1024, height: 768 }, hasTouch: true } },
    { name: 'phone', use: { channel: 'chrome', viewport: { width: 375, height: 667 }, hasTouch: true } },
    { name: 'webkit', use: { ...devices['iPad (gen 7) landscape'] }, testIgnore: /offline/ },
  ],
});
