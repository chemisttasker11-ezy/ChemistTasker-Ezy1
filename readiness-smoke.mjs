import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const executablePath = process.env.P4_CHROMIUM ?? '/tmp/chromium';
const browser = await chromium.launch({ executablePath, args: ['--single-process','--no-sandbox','--disable-setuid-sandbox','--no-zygote'] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const html = (label) => `<!doctype html><html lang="en"><head><title>Phase 4 QA smoke</title></head><body><main><h1>Available shifts</h1><button id="action">${label}</button></main></body></html>`;
  await page.setContent(html(''));
  const rule = () => new AxeBuilder({ page }).withRules(['button-name']).analyze();
  assert((await rule()).violations.some(v => v.id === 'button-name'));
  await page.locator('#action').evaluate(el => { el.textContent = 'Set availability'; });
  await page.getByRole('button', { name: 'Set availability' }).focus();
  await page.screenshot({ path: new URL('../../evidence/accessibility-smoke-390.png', import.meta.url).pathname });
  assert.equal((await rule()).violations.length, 0);
  console.log('Chromium rendered at 390px; axe caught the missing button name and passed after adding it.');
} finally { await browser.close(); }
