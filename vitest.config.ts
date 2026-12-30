import { defineConfig } from 'vitest/config';

// tests/phase1-scan.test.mjs uses node:test and runs through `npm run test:scan`.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary'],
      // Each file in these groups must reach the threshold on its own.
      thresholds: {
        perFile: true,
        'src/core/**/*.ts': { lines: 90 },
        'src/lock/**/*.ts': { lines: 90 },
        'src/egov/**/*.ts': { lines: 90 },
        'src/report/**/*.ts': { lines: 90 },
      },
    },
  },
});
