// Apply only the separately reviewed Windows evidence after every earlier reference recipe.
// Never generate a reference from the current comparison checkout.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const e2e = join(root, 'frontend_web', 'e2e');
const archive = join(e2e, 'reviewed-appearance', 'phase4-20261206');
const snapshotDir = join(e2e, 'frontend-appearance.spec.mjs-snapshots');
const sourceSpec = join(e2e, 'frontend-appearance.spec.mjs');
const comparator = join(e2e, 'support', 'appearanceComparison.mjs');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const normalized = file => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const manifestSource = normalized(join(archive, 'manifest.json'));
assert.equal(hash(manifestSource), '4c1de84e30cfe401b3ddccffa202fe44c9a75bf639c63072e2312f3611ad23e6',
  'Invalid independently reviewed Phase 4 manifest');
const manifest = JSON.parse(manifestSource);
assert.equal(manifest.source, 'a10b58013ef224c768ff0dc34cf7603821d797cf');
assert.equal(manifest.tree, '6d735ca5d89c6e48d50bc8cbd6bd3ca1287c06f6');
assert.equal(manifest.artifact, 15988433622);
assert.equal(manifest.archive_sha256, 'fef1c4eb7da22fcf491abeaae899faabb799f173f98d91c9913ff8f3ed80ca6b');
assert.ok(readFileSync(join(root, manifest.review), 'utf8').includes(manifest.source));

const all = ['invoices', 'invoice-review', 'pharmacy-overview', 'pharmacy-settings', 'chat', 'shift-filters']
  .flatMap(view => ['light', 'dark'].flatMap(theme => [390, 1440]
    .map(width => `${view}-${theme}-${width}-chromium-win32.png`))).sort();
const retained = 'chat-light-390-chromium-win32.png';
const approved = all.filter(name => name !== retained);
assert.equal(manifest.retain.name, retained);
assert.deepEqual(Object.keys(manifest.promoted).sort(), approved);
assert.deepEqual(readdirSync(archive).sort(), [...approved, 'manifest.json'].sort());

function verifyPng(bytes, width, height, name) {
  assert.ok(bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')), `Invalid reviewed PNG: ${name}`);
  assert.equal(bytes.readUInt32BE(16), width, name);
  assert.equal(bytes.readUInt32BE(20), height, name);
}
const files = new Map();
for (const name of approved) {
  const bytes = readFileSync(join(archive, name));
  const { width, height, sha256 } = manifest.promoted[name];
  assert.equal(width, name.includes('-390-') ? 390 : 1440, name);
  assert.equal(height, 960, name);
  verifyPng(bytes, width, height, name);
  assert.equal(hash(bytes), sha256, `Reviewed candidate bytes changed: ${name}`);
  files.set(name, bytes);
}
assert.equal(hash(readFileSync(join(e2e, 'reviewed-appearance', 'chat-20261130', retained))),
  manifest.retain.approved_sha256, 'The unchanged chat-light-390 reference must stay fixed');
assert.equal(hash(normalized(sourceSpec)), '48c44385f9ce454cbb1c77d174970367bbfef0109b57d2ef83673b6c3ebb4857');
const original = normalized(comparator);
assert.equal(hash(original), 'b22914fc35ffff12af7db61dee935b0a8e89bf0771cff43f56699aa7bda01a9f',
  'All previous date comparator controls must be intact before applying exact reviewed coordinates');

// Keep the reviewed comparator source intact in git. In this disposable CI checkout,
// enforce the four new y coordinates (both themes agreed); every other byte is preserved.
const invoice = manifest.geometry['invoices:light:1440'];
const shift = manifest.geometry['shift-filters:light:1440'];
assert.deepEqual(invoice, manifest.geometry['invoices:dark:1440']);
assert.deepEqual(shift, manifest.geometry['shift-filters:dark:1440']);
assert.equal(invoice[0].y, invoice[1].y);
const replacements = [
  ['y: 594,', `y: ${invoice[0].y},`, 2],
  ['y: 964.9375,', `y: ${shift[0].y},`, 1],
  ['y: 1014.9375,', `y: ${shift[1].y},`, 1],
];
let replacement = original;
for (const [before, after, count] of replacements) {
  assert.equal(replacement.split(before).length - 1, count);
  replacement = replacement.replaceAll(before, after);
}
assert.equal(hash(replacement), '0f275b1bbe36ed4d72c40d51bd34a47069246411c685729e68b68b3df40b6f48',
  'The post-reference overlay may replace only the exact reviewed date y coordinates');

const check = process.argv[2] === '--check';
assert.equal(process.argv.length, check ? 3 : 2);
if (!check) {
  assert.equal(process.platform, 'win32', 'Apply only after the approved Windows reference recipe');
  // Require every prior reference first, rather than configuring any missing reference to pass.
  for (const name of all) {
    const bytes = readFileSync(join(snapshotDir, name));
    verifyPng(bytes, name.includes('-390-') ? 390 : 1440, 960, name);
    if (name === retained) assert.equal(hash(bytes), manifest.retain.approved_sha256);
  }
  for (const [name, bytes] of files) writeFileSync(join(snapshotDir, name), bytes);
  writeFileSync(comparator, replacement);
}
console.log(`${check ? 'Validated' : 'Applied'} 23 individually reviewed Windows references and four exact date y-coordinates; retained chat light 390 and all comparison tolerances.`);
