'use strict';

// Actual-browser probe: existing pinned response bytes are supplied locally;
// all other requests are denied before the first page navigation.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const [resourceDir, executablePath, playwrightPath] = process.argv.slice(2);
assert(resourceDir, 'Pass a directory containing marked-cdn.js and purify-cdn.js.');
const { chromium } = require(playwrightPath || '../frontend_web/e2e/node_modules/playwright');
const htmlPath = path.resolve(__dirname, '../docs/qa/grill-me-20261121/OWNER_GRILL.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const sources = [
  { name: 'marked', url: 'https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js', file: 'marked-cdn.js' },
  { name: 'purify', url: 'https://cdnjs.cloudflare.com/ajax/libs/dompurify/3.1.6/purify.min.js', file: 'purify-cdn.js' },
].map(source => {
  const body = fs.readFileSync(path.resolve(resourceDir, source.file));
  const integrity = 'sha384-' + crypto.createHash('sha384').update(body).digest('base64');
  const tag = '<script src="' + source.url + '" integrity="' + integrity + '" crossorigin="anonymous"></script>';
  assert.equal(html.split(tag).length - 1, 1, 'Expected the pinned SRI tag for ' + source.name);
  return { ...source, body, tag };
});
const original = sources.reduce((page, source) =>
  page.replace(source.tag, '<script src="' + source.url + '"></script>'), html);
const documentUrl = 'http://127.0.0.1:8765/OWNER_GRILL.html';
const fontStylesheetUrl = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Space+Grotesk:wght@600;700&display=swap';
const marker = 'SYNTHETIC SRI ANSWER — no owner data';
const results = [];

(async () => {
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath: path.resolve(executablePath) } : {}),
    args: ['--no-sandbox'],
  });
  try {
    for (const scenario of [
      { name: 'authentic_bytes_render_retain_and_export', protected: true },
      ...sources.flatMap(source => [
        { name: source.name + '_changed_bytes_execute_without_sri', protected: false, altered: source.name },
        { name: source.name + '_changed_bytes_blocked_with_sri', protected: true, altered: source.name },
      ]),
    ]) {
      const context = await browser.newContext({ serviceWorkers: 'block' });
      const served = [];
      const unexpected = [];
      await context.route('**/*', async route => {
        const url = route.request().url();
        if (url === documentUrl) {
          return route.fulfill({ contentType: 'text/html', body: scenario.protected ? html : original });
        }
        // Typography is outside this integrity probe. Keep the HTML unchanged,
        // supply an empty font sheet, and never contact the external font host.
        if (url === fontStylesheetUrl) {
          return route.fulfill({ contentType: 'text/css', body: '' });
        }
        const source = sources.find(item => item.url === url);
        if (source) {
          served.push(source.name);
          const suffix = source.name === scenario.altered
            ? '\n;window.__ownerGrillAlteredByteExecuted = ' + JSON.stringify(source.name) + ';\n'
            : '';
          return route.fulfill({
            contentType: 'application/javascript',
            headers: { 'access-control-allow-origin': '*' },
            body: Buffer.concat([source.body, Buffer.from(suffix)]),
          });
        }
        unexpected.push(url);
        return route.abort('blockedbyclient');
      });
      const page = await context.newPage();
      const errors = [];
      page.on('console', message => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.goto(documentUrl, { waitUntil: 'load' });
      await page.locator('#nav button').first().waitFor({ state: 'visible' });
      assert.deepEqual([...new Set(served)].sort(), ['marked', 'purify']);
      assert.deepEqual(unexpected, [], 'No unplanned requests should be made');
      if (!scenario.altered) {
        assert.equal(await page.evaluate(() => typeof window.marked.parse), 'function');
        assert.equal(await page.evaluate(() => window.DOMPurify.version), '3.1.6');
        assert.equal(await page.evaluate(() => md('**Synthetic** <img src=x onerror="bad()">')),
          '<p><strong>Synthetic</strong> <img src="x"></p>\n');
        const count = await page.locator('#nav button').count();
        let area = -1;
        for (let index = 0; index < count; index++) {
          await page.locator('#nav button').nth(index).click();
          if (await page.locator('[data-act="other"]').count()) { area = index; break; }
        }
        assert(area >= 0, 'A real answerable question must be reachable');
        const card = page.locator('.card').filter({ has: page.locator('[data-act="other"]') }).first();
        const uid = await card.getAttribute('data-uid');
        await card.locator('[data-act="other"]').click();
        const answer = page.locator('[data-uid="' + uid + '"] textarea[data-note]');
        await answer.fill(marker);
        const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('grill267-simple-v1')));
        assert.deepEqual(Object.keys(stored), [uid]);
        assert.equal(stored[uid].note, marker);
        await page.reload({ waitUntil: 'load' });
        await page.locator('#nav button').nth(area).click();
        assert.equal(await answer.inputValue(), marker, 'The real input must retain the answer after reload');
        await page.locator('#exportBtn').click();
        const exported = await page.locator('#exportText').inputValue();
        assert.equal(exported.split('\n').length, 1, 'Only the synthetic answer is exported');
        assert(exported.includes(marker));
        assert.equal(errors.length, 0, 'Authentic pinned scripts should produce no browser errors');
      } else {
        const actual = await page.evaluate(() => window.__ownerGrillAlteredByteExecuted);
        if (scenario.protected) {
          assert.equal(actual, undefined, 'Changed script bytes must not execute');
          assert.equal(await page.evaluate(name => typeof window[name === 'marked' ? 'marked' : 'DOMPurify'], scenario.altered), 'undefined');
          assert(errors.some(message => message.includes(sources.find(source => source.name === scenario.altered).url)
            && /integrity|digest/i.test(message) && /blocked/i.test(message)),
          'The browser must report an actual SRI block for the changed script');
        } else {
          assert.equal(actual, scenario.altered, 'The negative control must actually execute changed bytes');
        }
      }
      results.push({ scenario: scenario.name, passed: true, scripts_served: [...new Set(served)].sort() });
      await context.close();
    }
    console.log(JSON.stringify({
      html_sha256: crypto.createHash('sha256').update(html).digest('hex'),
      reconstructed_original_sha256: crypto.createHash('sha256').update(original).digest('hex'),
      browser: browser.version(), playwright: require(path.join(path.dirname(require.resolve(playwrightPath || '../frontend_web/e2e/node_modules/playwright')), 'package.json')).version,
      launch_args: ['--no-sandbox'], external_requests_allowed: false,
      synthetic_answer_only: true, tests: results.length, passed: results.length, skipped: 0, results,
    }, null, 2));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
