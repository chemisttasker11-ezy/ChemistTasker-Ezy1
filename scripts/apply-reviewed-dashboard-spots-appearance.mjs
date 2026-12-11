// The approved Windows reference chain runs first. Apply only inspected image regions,
// never update snapshots from the checkout under test or alter comparison settings.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const e2e = join(root, 'frontend_web', 'e2e');
const { PNG } = createRequire(join(e2e, 'package.json'))('pngjs');
const reviewed = join(e2e, 'reviewed-appearance');
const archive = join(reviewed, 'phase4-dashboard-20261211');
const snapshotDir = join(e2e, 'frontend-appearance.spec.mjs-snapshots');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const check = process.argv[2] === '--check';
assert.equal(process.argv.length, check ? 3 : 2);
const json = readFileSync(join(archive, 'manifest.json'), 'utf8').replace(/\r\n/g, '\n');
assert.equal(hash(json), '6d5245cbb70a2f7be4f97f0dba096432088c7d0e7d754d8163ca233fdf89d486', 'Only the separately reviewed Windows manifest is allowed');
const manifest = JSON.parse(json);
assert.equal(manifest.source, '054e0e0efad58f7f3ff90d3bb1f47a66296df7da');
assert.equal(manifest.run, 48723895443);
assert.equal(manifest.artifact, 16492301536);
if (!check) {
  assert.equal(process.platform, 'win32');
  assert.equal(execFileSync('git', ['rev-parse', manifest.source + '^{tree}'], { cwd: root, encoding: 'utf8' }).trim(), manifest.tree);
}

const views = ['chat', 'invoice-review', 'invoices', 'pharmacy-overview', 'pharmacy-settings', 'shift-filters'];
const permitted = views.flatMap(view => ['light', 'dark'].flatMap(mode =>
  (view.startsWith('pharmacy-') ? [390, 1440] : [1440]).map(width => `${view}-${mode}-${width}-chromium-win32.png`))).sort();
assert.deepEqual(Object.keys(manifest.patches).sort(), permitted);
const used = new Set(['manifest.json']);
const outputs = [];
for (const name of permitted) {
  const entry = manifest.patches[name];
  const mobile = name.includes('-390-');
  const pharmacy = name.startsWith('pharmacy-');
  const expectedBoxes = mobile ? [[10, 234, 254, 19]] : [
    [17, 143, name.startsWith('shift-filters-') ? 63 : 38, 798],
    ...(pharmacy ? [[313, 239, 253, 19]] : []),
  ];
  assert.deepEqual(entry.regions.map(({ x, y, width, height }) => [x, y, width, height]), expectedBoxes, name);
  assert.equal(entry.previous_archive, mobile ? 'phase4-20261210' : 'phase4-20261211');
  const target = join(snapshotDir, name);
  const previous = readFileSync(check ? join(reviewed, entry.previous_archive, name) : target);
  assert.equal(hash(previous), entry.previous_sha256, `Unexpected previous reference: ${name}`);
  const output = PNG.sync.read(previous);
  assert.equal(output.width, mobile ? 390 : 1440);
  assert.equal(output.height, 960);
  for (const { file, x, y, width, height } of entry.regions) {
    assert.match(file, /^[a-f0-9]{64}\.png$/);
    used.add(file);
    const bytes = readFileSync(join(archive, file));
    assert.equal(hash(bytes), file.slice(0, 64));
    const crop = PNG.sync.read(bytes);
    assert.equal(crop.width, width);
    assert.equal(crop.height, height);
    PNG.bitblt(crop, output, 0, 0, width, height, x, y);
  }
  outputs.push([target, PNG.sync.write(output)]);
}
assert.deepEqual(readdirSync(archive).sort(), [...used].sort());
if (!check) for (const [path, bytes] of outputs) writeFileSync(path, bytes);
console.log(`${check ? 'Validated' : 'Applied'} 16 Windows references with only the reviewed sidebar artwork and pharmacy address regions changed.`);
