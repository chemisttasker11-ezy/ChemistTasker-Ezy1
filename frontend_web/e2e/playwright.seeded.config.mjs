import { defineConfig } from '@playwright/test';
import base from './playwright.config.mjs';

if (process.env.CT_RUN_SEEDED_STACK !== '1' || !process.env.E2E_AUTH_NEXT_PORT) {
  throw new Error('Run npm run test:e2e:seeded to create the disposable seeded stack.');
}

export default defineConfig({
  ...base,
  testMatch: [
    'frontend-seeded-acceptance.spec.mjs',
    'frontend-session-seeded.spec.mjs',
    'frontend-marketplace-seeded.spec.mjs',
    'frontend-availability-seeded.spec.mjs',
    'frontend-alert-preferences-seeded.spec.mjs',
    'frontend-ratings-seeded.spec.mjs',
    'frontend-referee-seeded.spec.mjs',
  ],
  testIgnore: [],
  workers: 1,
  retries: 0,
  forbidOnly: true,
  outputDir: '.e2e/seeded-results',
  reporter: [['line'], ['html', { outputFolder: '.e2e/seeded-report', open: 'never' }]],
  webServer: {
    command: `"${process.execPath}" support/start-authenticated-stack.mjs ${process.env.E2E_AUTH_NEXT_PORT}`,
    url: `${process.env.CT_SEEDED_NEXT_ORIGIN}/login`,
    timeout: 600_000,
    reuseExistingServer: false,
    stdout: 'pipe',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
  },
});
