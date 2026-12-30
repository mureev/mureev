import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['test/*.vitest.mjs'],
    environment: 'jsdom',
    allowOnly: false,
    reporters: ['default', ['json', { outputFile: '.checks/tests.json' }]],
    coverage: {
      provider: 'v8',
      enabled: true,
      include: ['.checks/theme.js', '.checks/terminal.js'],
      reportsDirectory: '.checks/coverage',
      reporter: ['text', 'json-summary'],
      thresholds: { lines: 70, perFile: true },
    },
  },
});
