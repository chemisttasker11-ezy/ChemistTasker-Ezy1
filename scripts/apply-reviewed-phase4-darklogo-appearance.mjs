// Apply the reviewed dark-mode logo / avatar references after every earlier reference recipe.
// The PNGs are CI's own renders of the pinned source commit; never generate them from the comparison checkout.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const e2e = join(root, 'frontend_web', 'e2e');
const archive = join(e2e, 'reviewed-appearance', 'phase4-20261210');
const snapshotDir = join(e2e, 'frontend-appearance.spec.mjs-snapshots');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const manifestSource = readFileSync(join(archive, 'manifest.json'), 'utf8').replace(/\r\n/g, '\n');
assert.equal(hash(manifestSource), '9ff383c12ea9e9ea1c239adc3134a9646aba3aa0df68b9b3e0b29171991c8e3a',
  'Invalid reviewed dark-logo manifest');
const manifest = JSON.parse(manifestSource);
assert.match(manifest.source, /^[0-9a-f]{40}$/);
assert.ok(readFileSync(join(root, manifest.review), 'utf8').includes(manifest.source), 'Review must name the source commit');
const names = Object.keys(manifest.promoted).sort();
assert.equal(names.length, 17);
assert.deepEqual(readdirSync(archive).sort(), [...names, 'manifest.json'].sort());

const files = new Map();
for (const name of names) {
  const bytes = readFileSync(join(archive, name));
  const { width, height, sha256 } = manifest.promoted[name];
  assert.ok(bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')), `Invalid PNG: ${name}`);
  assert.equal(width, name.includes('-390-') ? 390 : 1440, name);
  assert.equal(height, 960, name);
  assert.equal(bytes.readUInt32BE(16), width, name);
  assert.equal(bytes.readUInt32BE(20), height, name);
  assert.equal(hash(bytes), sha256, `Reviewed bytes changed: ${name}`);
  files.set(name, bytes);
}

const check = process.argv[2] === '--check';
assert.equal(process.argv.length, check ? 3 : 2);
if (!check) for (const [name, bytes] of files) writeFileSync(join(snapshotDir, name), bytes);
console.log(`${check ? 'Validated' : 'Applied'} ${files.size} reviewed dark-logo/avatar Windows references.`);
