import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: '.', testMatch: /frontend-internal-candidate-response-recovery\.spec\.mjs/,
  timeout: 30_000, expect: { timeout: 8000 }, workers: 1, reporter: 'list',
  outputDir: process.env.CT_CANDIDATE_RESPONSES_RESULTS,
  use: {
    baseURL: 'http://127.0.0.1:' + process.env.CT_CANDIDATE_RESPONSES_PORT, reducedMotion: 'reduce',
    timezoneId: 'Australia/Brisbane', deviceScaleFactor: 1,
    ...(process.env.CT_CHROMIUM ? { launchOptions: { executablePath: process.env.CT_CHROMIUM,
      args: ['--single-process', '--no-sandbox', '--disable-setuid-sandbox', '--no-zygote'] } } : {}),
  },
});
