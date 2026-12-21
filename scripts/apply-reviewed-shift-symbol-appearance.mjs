// Layer only the inspected Shift Centre symbols onto the reviewed Windows
// references. Never read candidate screenshots or relax the visual comparator.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const e2e = join(root, 'frontend_web', 'e2e');
const { PNG } = createRequire(join(e2e, 'package.json'))('pngjs');
const reviewed = join(e2e, 'reviewed-appearance');
const prior = join(reviewed, 'phase4-dashboard-20261211');
const snapshotDir = join(e2e, 'frontend-appearance.spec.mjs-snapshots');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const check = process.argv[2] === '--check';
assert.equal(process.argv.length, check ? 3 : 2);
const json = readFileSync(join(reviewed, 'phase4-shift-symbol-20261214', 'manifest.json'), 'utf8').replace(/\r\n/g, '\n');
assert.equal(hash(json), '3741eeacc306dc21501d7f8dd71931f11076ebcd11ebc49a0f4226d385fc5f50', 'Use the reviewed Windows reference only');
const { source, tree, run, artifact, patches } = JSON.parse(json);
assert.equal(source, '98fe70a089cef308b277ef193dc36b9412e8e67c');
assert.equal(run, 49100772204);
assert.equal(artifact, 16670876922);
if (!check) {
  assert.equal(process.platform, 'win32');
  assert.equal(execFileSync('git', ['rev-parse', source + '^{tree}'], { cwd: root, encoding: 'utf8' }).trim(), tree);
}

const views = ['chat', 'invoice-review', 'invoices', 'pharmacy-overview', 'pharmacy-settings', 'shift-filters'];
const allowed = views.flatMap(view => ['dark', 'light'].map(mode => [view, `${view}-${mode}-1440-chromium-win32.png`]));
assert.deepEqual(Object.keys(patches).sort(), allowed.map(([, name]) => name).sort());

const oldPatches = check ? JSON.parse(readFileSync(join(prior, 'manifest.json'), 'utf8')).patches : null;
const outputs = allowed.map(([view, name]) => {
  const entry = patches[name];
  const target = join(snapshotDir, name);
  let previous;
  if (oldPatches) {
    // Rebuild the previous reference in memory for a non-writing local check.
    const old = oldPatches[name];
    const base = readFileSync(join(reviewed, old.previous_archive, name));
    assert.equal(hash(base), old.previous_sha256, name);
    const image = PNG.sync.read(base);
    for (const { file, x, y, width, height } of old.regions) {
      const bytes = readFileSync(join(prior, file));
      assert.equal(hash(bytes), file.slice(0, 64), name);
      PNG.bitblt(PNG.sync.read(bytes), image, 0, 0, width, height, x, y);
    }
    previous = PNG.sync.write(image);
  } else previous = readFileSync(target);
  assert.equal(hash(previous), entry.previous_sha256, `Unexpected previous reference: ${name}`);
  const output = PNG.sync.read(previous);
  assert.equal(output.width, 1440);
  assert.equal(output.height, 960);
  const sidebarY = ['chat', 'invoices', 'shift-filters'].includes(view) ? 737 : 688;
  const boxes = [[24, sidebarY, 25, 25], ...(view === 'pharmacy-overview' ? [[1073, 790, 19, 18]] : [])];
  assert.deepEqual(entry.regions.map(({ x, y, width, height }) => [x, y, width, height]), boxes, name);
  for (const { png, sha256, x, y, width, height } of entry.regions) {
    const bytes = Buffer.from(png, 'base64');
    assert.equal(hash(bytes), sha256, name);
    const crop = PNG.sync.read(bytes);
    assert.equal(crop.width, width);
    assert.equal(crop.height, height);
    PNG.bitblt(crop, output, 0, 0, width, height, x, y);
  }
  return [target, PNG.sync.write(output)];
});
if (!check) for (const [target, bytes] of outputs) writeFileSync(target, bytes);
console.log(`${check ? 'Validated' : 'Applied'} 12 Windows desktop references; only Shift Centre icon pixels changed.`);
