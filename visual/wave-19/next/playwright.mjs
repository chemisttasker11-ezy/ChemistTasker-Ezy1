import { defineConfig } from '../../../ct-wave19-next-goods/frontend_web/e2e/node_modules/@playwright/test/index.mjs';
export default defineConfig({
 testDir:'../../../ct-wave19-next-goods/frontend_web/e2e',
 workers:1,retries:0,timeout:18000,reporter:'list',
 use:{browserName:'chromium',launchOptions:{executablePath:'/tmp/chromium',args:['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote']}},
});
