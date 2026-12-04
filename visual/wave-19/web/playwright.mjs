import { defineConfig } from '/workspace/scratch/392c341c6c60/ct-wave19-posted-web/frontend_web/e2e/node_modules/@playwright/test/index.mjs';
export default defineConfig({
 testDir: '/workspace/scratch/392c341c6c60/ct-wave19-posted-web/frontend_web/e2e',
 testMatch: /frontend-(poster-detail-recovery|whole-post-preview)\.spec\.mjs/,
 timeout: 18000, workers: 1, reporter: 'list', outputDir: '/workspace/scratch/392c341c6c60/phase4-readiness/evidence/wave19-posted-web/results',
 use: {baseURL:'http://127.0.0.1:45436', browserName:'chromium',locale:'en-AU',timezoneId:'Australia/Brisbane',
 launchOptions:{executablePath:'/tmp/chromium',args:['--no-sandbox','--disable-setuid-sandbox','--no-zygote']}}
});
