import { defineConfig } from '/workspace/scratch/392c341c6c60/ct-wave20-shell-dark/frontend_web/e2e/node_modules/@playwright/test/index.mjs';
export default defineConfig({
 testDir: '/workspace/scratch/392c341c6c60/ct-wave20-shell-dark/frontend_web/e2e',
 testMatch: /frontend-(dashboard-contrast|role-switching|admin-assignment-labels)\.spec\.mjs/,
 timeout: 18000, workers: 1, reporter: 'list', outputDir: '/workspace/scratch/392c341c6c60/phase4-readiness/evidence/wave20-shell-dark/results',
 use: {baseURL:process.env.CT_TEST_BASE||'http://127.0.0.1:45441', browserName:'chromium', locale:'en-AU',timezoneId:'Australia/Brisbane',
 launchOptions:{executablePath:'/tmp/chromium',args:['--no-sandbox','--disable-setuid-sandbox','--no-zygote']}}
});
