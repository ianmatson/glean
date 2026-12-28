import { defineConfig } from '@playwright/test';

// One regression test, on a phone, in the installed Chrome.
export default defineConfig({
  testDir: 'tests/e2e',
  use: {
    baseURL: 'http://localhost:4173',
    actionTimeout: 6_000,
    channel: 'chrome',
    viewport: { width: 375, height: 667 },
    hasTouch: true,
    contextOptions: { reducedMotion: 'reduce' },
  },
  webServer: { command: 'npx vite preview', port: 4173, reuseExistingServer: true },
});
