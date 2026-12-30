import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'test',
  testMatch: '**/*.spec.mjs',
  forbidOnly: true,
  failOnFlakyTests: true,
  outputDir: '.checks/results',
  reporter: [['list'], ['./test/journeys.mjs']],
  use: { browserName: 'chromium' },
});
