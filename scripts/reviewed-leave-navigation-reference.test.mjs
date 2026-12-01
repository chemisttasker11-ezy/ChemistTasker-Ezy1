import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { assertReferenceIdentity, inspectReferenceDelta, normalizedSourceDigest, referenceIdentity, validateCaptureReport, views } from './reviewed-leave-navigation-reference.mjs';

const requireE2E = createRequire(new URL('../frontend_web/e2e/package.json', import.meta.url));
const { PNG } = requireE2E('pngjs');
const referenceE2E = path.resolve('fixed-independent-reference/frontend_web/e2e');
const clone = value => JSON.parse(JSON.stringify(value));
for (const [file, expected, before, after] of [
  ['frontend-appearance.spec.mjs', 'aeadc4fd9afcab0169282e40b74f4d5831479f1bd94e28d5b0b7a900121716a5', 'maxDiffPixels: 0', 'maxDiffPixels: 1'],
  ['support/appearanceComparison.mjs', 'b22914fc35ffff12af7db61dee935b0a8e89bf0771cff43f56699aa7bda01a9f', 'threshold: 0.2', 'threshold: 0.3'],
]) test(`${file} source binding permits only Git CRLF conversion`, () => {
  const source = readFileSync(new URL(`../frontend_web/e2e/${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(normalizedSourceDigest(Buffer.from(source)), expected);
  assert.equal(normalizedSourceDigest(Buffer.from(source.replace(/\n/g, '\r\n'))), expected);
  assert.ok(source.includes(before));
  for (const changed of [source.replace(before, after), ' ' + source, source.replace(/\n/g, '\r')]) {
    assert.notEqual(normalizedSourceDigest(Buffer.from(changed)), expected);
  }
});
function report() {
  return { config: { rootDir: referenceE2E, configFile: path.join(referenceE2E, 'playwright.config.mjs'), updateSnapshots: 'all',
    argv: ['node', 'playwright', 'test', 'frontend-leave-navigation-reference.capture.spec.mjs', '--update-snapshots=all', '--retries=0'] },
  stats: { expected: 12, unexpected: 0, skipped: 0, flaky: 0 }, errors: [], suites: [{ specs: views.flatMap(view => ['dark', 'light'].map(mode => ({
    title: `${view} ${mode} 1440px keeps its appearance`, tests: [{ projectName: 'chromium', results: [{ status: 'passed', retry: 0 }] }],
  }))) }] };
}

test('only the exact previously approved source, tree and parent identify the reference', () => {
  assert.doesNotThrow(() => assertReferenceIdentity(clone(referenceIdentity)));
  for (const field of ['source', 'tree', 'parent']) {
    assert.throws(() => assertReferenceIdentity({ ...referenceIdentity, [field]: '16dfed7d3b98104a84003f7517a8aa2661dd2a98' }), /fixed source/);
  }
});

test('only all twelve desktop captures from the independent directory pass report validation', () => {
  assert.equal(validateCaptureReport(report(), referenceE2E).length, 12);
});

for (const [name, change] of [
  ['candidate execution directory', value => { value.config.rootDir = path.resolve('candidate/frontend_web/e2e'); }],
  ['different config', value => { value.config.configFile = path.join(referenceE2E, 'different.config.mjs'); }],
  ['different capture spec', value => { value.config.argv = value.config.argv.filter(argument => !argument.endsWith('.spec.mjs')); }],
  ['capture without explicit update', value => { value.config.argv = value.config.argv.filter(argument => argument !== '--update-snapshots=all'); }],
  ['resolved non-capture update mode', value => { value.config.updateSnapshots = 'missing'; }],
  ['skipped case', value => { value.stats.skipped = 1; }],
  ['unexpected failure', value => { value.stats.unexpected = 1; }],
  ['flaky result', value => { value.stats.flaky = 1; }],
  ['runner error', value => { value.errors.push({ message: 'capture failed' }); }],
  ['omitted view', value => { value.suites[0].specs.pop(); }],
  ['duplicated view', value => { value.suites[0].specs[1] = clone(value.suites[0].specs[0]); }],
  ['wrong browser', value => { value.suites[0].specs[0].tests[0].projectName = 'webkit'; }],
  ['failed attempt', value => { value.suites[0].specs[0].tests[0].results[0].status = 'failed'; }],
  ['retry-labelled result', value => { value.suites[0].specs[0].tests[0].results[0].retry = 1; }],
  ['multiple attempts', value => { value.suites[0].specs[0].tests[0].results.push({ status: 'passed', retry: 1 }); }],
]) test(`reference report refuses ${name}`, () => {
  const value = report(); change(value); assert.throws(() => validateCaptureReport(value, referenceE2E));
});

// Synthetic raster probes test the reference safety check only. They are never
// written as screenshots, proposed references, browser evidence or live goldens.
function png(width = 1440, height = 960, changes = []) {
  const image = new PNG({ width, height }); image.data.fill(255);
  for (const [left, top] of changes) for (let y = top; y < top + 6; y++) for (let x = left; x < left + 6; x++) {
    image.data.set([0, 0, 0, 255], (y * width + x) * 4);
  }
  return PNG.sync.write(image);
}
const unchanged = png();
test('the bounded proposal check accepts the reviewed worker and owner lower-sidebar delta', () => {
  assert.equal(inspectReferenceDelta(png(1440, 960, [[30, 550]]), unchanged, 'chat').pixels, 36);
  assert.equal(inspectReferenceDelta(png(1440, 960, [[30, 650]]), unchanged, 'invoice-review').pixels, 36);
});

for (const [name, change] of [['main content', [600, 650]], ['header', [30, 50]], ['upper navigation', [30, 300]], ['fixed Logout footer', [30, 930]]]) {
  test(`proposal check refuses an additional ${name} change`, () => {
    assert.throws(() => inspectReferenceDelta(png(1440, 960, [[30, 550], change]), unchanged, 'chat'), /Unreviewed/);
  });
}
test('owner references cannot inherit the broader worker navigation start position', () => {
  assert.throws(() => inspectReferenceDelta(png(1440, 960, [[30, 550]]), unchanged, 'pharmacy-settings'), /Unreviewed/);
});
test('only existing native date placeholder glyphs are excluded; input borders still fail', () => {
  assert.equal(inspectReferenceDelta(png(1440, 960, [[30, 550], [1050, 610]]), unchanged, 'invoices').pixels, 36);
  assert.throws(() => inspectReferenceDelta(png(1440, 960, [[30, 550], [1034, 596]]), unchanged, 'invoices'), /Unreviewed/);
});
test('unchanged, phone-sized and unknown-view images cannot replace desktop references', () => {
  assert.throws(() => inspectReferenceDelta(unchanged, unchanged, 'chat'), /must include/);
  assert.throws(() => inspectReferenceDelta(png(390, 960), unchanged, 'chat'));
  assert.throws(() => inspectReferenceDelta(unchanged, unchanged, 'unknown'));
});
