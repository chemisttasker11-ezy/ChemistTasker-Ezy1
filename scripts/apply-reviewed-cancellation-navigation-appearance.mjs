// Apply only the inspected Windows cancellation-navigation artifacts. This never
// captures a candidate or changes the normal zero-difference comparison.
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, existsSync, lstatSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const directory = path.join(root, 'frontend_web/e2e/reviewed-appearance/cancellation-navigation-20261130');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--check')) throw new Error('Only --check is supported.');
const manifestPath = path.join(directory, 'manifest.json');
const stat = lstatSync(manifestPath);
if (!stat.isFile() || stat.size > 128 * 1024) throw new Error('Invalid reviewed manifest file.');
const manifestBytes = readFileSync(manifestPath);
if (digest(manifestBytes) !== '1c477991dda14cc2ca2035c49860332f962238dea09ef857006079632d4484c6') throw new Error('Reviewed manifest checksum mismatch.');
const manifest = JSON.parse(manifestBytes.toString('utf8'));
const expected = ['chat', 'invoice-review', 'invoices', 'pharmacy-overview', 'pharmacy-settings']
  .flatMap(view => ['dark', 'light'].map(mode => `${view}-${mode}-1440-chromium-win32.png`)).sort();
if (JSON.stringify(Object.keys(manifest.files).sort()) !== JSON.stringify(expected)) {
  throw new Error('This review is limited to exactly ten desktop cancellation-navigation references.');
}
if (manifest.reviewed_source !== '974c4dbaeba670f857674a702d6ee36d7ff0692d'
    || manifest.comparison_checkout !== 'ddd71a5644eb44426494cbaa0a67f8bd5280b821'
    || manifest.approved_main_source !== '25ef200f0c32b2b6fc764a4d05a648b604038794'
    || manifest.workflow_run !== 46419204825 || manifest.job !== 141849686423
    || manifest.artifact_id !== 15378024934
    || manifest.artifact_sha256 !== '6a5d649a2366f88c8046d6bfa994a48d7e28075a8641b945a748cd231f78bad6'
    || !existsSync(path.join(root, manifest.review))
    || !existsSync(path.join(root, manifest.recovered_original_review.review))
    || digest(readFileSync(path.join(root, manifest.recovered_original_review.manifest))) !== manifest.recovered_original_review.manifest_sha256) {
  throw new Error('Missing immutable source and inspected visual evidence.');
}
const snapshots = path.join(root, 'frontend_web/e2e/frontend-appearance.spec.mjs-snapshots');
for (const name of expected) {
  const file = path.join(directory, name), stat = lstatSync(file), bytes = readFileSync(file);
  if (!stat.isFile() || bytes.length < 33 || bytes.length > 2 * 1024 * 1024
      || !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      || bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR'
      || bytes.readUInt32BE(16) !== 1440 || bytes.readUInt32BE(20) !== 960) throw new Error(`Invalid reviewed PNG: ${name}`);
  if (digest(bytes) !== manifest.files[name]) throw new Error(`Reviewed artifact checksum mismatch: ${name}`);
  if (!existsSync(path.join(snapshots, name))) throw new Error(`Approved-main reference missing: ${name}`);
}
if (!args.length) {
  for (const name of expected) copyFileSync(path.join(directory, name), path.join(snapshots, name));
}
console.log(`${process.argv.includes('--check') ? 'Validated' : 'Applied'} ten inspected desktop cancellation-navigation references. Phone references, date geometry, comparison thresholds and all assertions remain unchanged.`);
