import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  timeout: 20_000,
  expect: { timeout: 5_000 },
  use: { baseURL: 'http://localhost:4174', channel: 'chrome' },
  webServer: { command: 'npx vite preview', port: 4174, reuseExistingServer: true },
});
