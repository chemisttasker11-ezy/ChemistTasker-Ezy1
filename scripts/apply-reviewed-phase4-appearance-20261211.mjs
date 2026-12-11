// Apply an explicitly reviewed, immutable Windows capture. The candidate must
// never generate its comparison reference or select the cases it can replace.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const e2e = join(root, 'frontend_web', 'e2e');
const archive = join(e2e, 'reviewed-appearance', 'phase4-20261211');
const snapshots = join(e2e, 'frontend-appearance.spec.mjs-snapshots');
const comparator = join(e2e, 'support', 'appearanceComparison.mjs');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const normal = file => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

const names = ['chat', 'invoice-review', 'invoices', 'pharmacy-overview', 'pharmacy-settings', 'shift-filters']
  .flatMap(view => ['light', 'dark'].flatMap(mode => (view === 'shift-filters' ? [390, 1440] : [1440])
    .map(width => `${view}-${mode}-${width}-chromium-win32.png`))).sort();
const check = process.argv[2] === '--check';
assert.equal(process.argv.length, check ? 3 : 2);
const json = normal(join(archive, 'manifest.json'));
assert.equal(digest(json), '99f8cadf233acad309431ef8ee3cdf5ae8fba55b80476449ea88ec9050ea315a', 'Expected the independently reviewed Windows manifest');
const manifest = JSON.parse(json);
assert.equal(manifest.source, '90afad8ef98f7b4e9c14a2f5a2439b684edae723');
assert.equal(manifest.tree, '98633c9e758d394feeb630e7d7536f28834de7e1');
assert.equal(manifest.platform, 'win32');
assert.ok(normal(join(root, manifest.review)).includes(manifest.source));
assert.deepEqual(Object.keys(manifest.promoted).sort(), names);
assert.deepEqual(readdirSync(archive).sort(), [...names, 'manifest.json'].sort());
const files = names.map(name => {
  const width = name.includes('-390-') ? 390 : 1440;
  const bytes = readFileSync(join(archive, name));
  assert.ok(bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')), name);
  assert.equal(bytes.readUInt32BE(16), width, name);
  assert.equal(bytes.readUInt32BE(20), 960, name);
  assert.equal(digest(bytes), manifest.promoted[name], name);
  return [name, bytes];
});

const geometryNames = ['invoices', 'shift-filters'];
assert.deepEqual(Object.keys(manifest.geometry).sort(), geometryNames);
for (const [view, boxes] of Object.entries(manifest.geometry)) {
  assert.equal(boxes.length, 2, view);
  for (const box of boxes) {
    assert.deepEqual(Object.keys(box).sort(), ['height', 'width', 'x', 'y']);
    for (const n of Object.values(box)) assert.ok(Number.isFinite(n) && n >= 0 && n <= 1440);
    assert.ok(box.height >= 40 && box.width >= 170);
    assert.ok(box.x + box.width <= 1440);
  }
}

// Keep the prior source-controlled comparator and earlier review overlay
// intact. Replace its exact four fixed rectangles only in the comparison
// checkout. The pixel matcher, glyph-only mask, and tolerances stay unchanged.
const prior = normal(comparator);
if (!check) {
  assert.equal(process.platform, 'win32');
  assert.equal(execFileSync('git', ['rev-parse', `${manifest.source}^{tree}`], { cwd: root, encoding: 'utf8' }).trim(),
    manifest.tree, 'Could not verify the immutable capture source tree');
  assert.equal(digest(prior), '0f275b1bbe36ed4d72c40d51bd34a47069246411c685729e68b68b3df40b6f48');
  const changed = geometryNames.reduce((current, key) => {
    const marker = key === 'invoices' ? '  invoices:' : "  'shift-filters':";
    const lines = current.split('\n');
    const hits = lines.map((line, index) => line.startsWith(marker) ? index : -1).filter(index => index >= 0);
    assert.equal(hits.length, 1, key);
    lines[hits[0]] = `${marker} [${manifest.geometry[key].map(box =>
      `{ x: ${box.x}, y: ${box.y}, width: ${box.width}, height: ${box.height} }`).join(', ')}],`;
    return lines.join('\n');
  }, prior);
  assert.equal(digest(changed), 'dca9a0f778c07169b8706f5327b2593c1cc34b2b630d88a1684692b9f125b21f', 'Only the four reviewed date rectangles may change');
  // Check every prior reference before modifying the disposable checkout.
  const targets = files.map(([name, bytes]) => {
    const target = join(snapshots, name);
    const approved = readFileSync(target);
    assert.ok(approved.subarray(0, 24).equals(bytes.subarray(0, 24)), name);
    return [target, bytes];
  });
  for (const [target, bytes] of targets) writeFileSync(target, bytes);
  writeFileSync(comparator, changed);
}
console.log(`${check ? 'Validated' : 'Applied'} ${files.length} exact reviewed Windows references; 10 references and all comparison tolerances unchanged.`);
