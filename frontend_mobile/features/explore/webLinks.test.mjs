import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const src = readFileSync(new URL('./webLinks.ts', import.meta.url), 'utf8');
const exports = {};
const routes = {};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('./publicHubRoutes.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: routes });
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
vm.runInNewContext(js, { exports, URL, process: { env: {} }, require: name => name === './publicHubRoutes' ? routes : ({}) });

test('public link rules reject scripts, files and credential-bearing links', () => {
  for (const value of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', '//evil.example/x', 'https://x:y@example.com']) {
    assert.equal(exports.safePublicUrl(value), null);
  }
  assert.equal(exports.safePublicUrl('https://example.com/a'), 'https://example.com/a');
  assert.equal(exports.safePublicUrl('mailto:info@example.com'), 'mailto:info@example.com');
  assert.equal(exports.safePublicUrl('mailto:info@example.com', true), null);
});

test('site origin is configured, HTTPS-only and every outbound path is relative', () => {
  assert.equal(exports.publicWebOrigin('https://staging.chemisttasker.com.au/learn'), 'https://staging.chemisttasker.com.au');
  assert.equal(exports.publicWebOrigin('http://wrong.example/'), 'https://chemisttasker.com.au');
  assert.equal(exports.publicWebUrl('/privacy-policy'), 'https://chemisttasker.com.au/privacy-policy');
  assert.equal(exports.publicWebUrl('/privacy-policy?version=2026-01-15.1'), 'https://chemisttasker.com.au/privacy-policy?version=2026-01-15.1');
  assert.equal(exports.publicWebUrl('/terms-of-service?version=2025-06-15.1'), 'https://chemisttasker.com.au/terms-of-service?version=2025-06-15.1');
  for (const path of ['//evil.example', '/../../admin', 'https://evil.example', '/blog/a?redirect=x',
    '/terms-of-service?version=x&redirect=evil', '/privacy-policy?version=../admin', '/privacy-policy?version=%2f', '/privacy-policy#x']) {
    assert.throws(() => exports.publicWebUrl(path));
  }
});

 test('community browser handoff allows only recognized hubs and positive post ids', () => {
  assert.equal(exports.publicHubPath(), '/hubs');
  assert.equal(exports.publicHubPath('pharmacist'), '/hubs/pharmacist');
  assert.equal(exports.publicHubPath('public', '42'), '/hubs/posts/42');
  for (const hub of ['../admin', 'https://evil.example', 'public?token=secret', ['public']]) assert.throws(() => exports.publicHubPath(hub));
  for (const id of ['0', '-1', '1/2', '1?token=secret', '9007199254740992', ['1']]) assert.throws(() => exports.publicHubPath('public', id));
 });
