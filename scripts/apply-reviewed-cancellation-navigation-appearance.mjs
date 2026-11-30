// Apply only the inspected Windows cancellation-navigation artifacts. This never
// captures a candidate or changes the normal zero-difference comparison.
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const directory = path.join(root, 'frontend_web/e2e/reviewed-appearance/cancellation-navigation-20261130');
const manifest = JSON.parse(readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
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
    || !existsSync(path.join(root, manifest.review))) {
  throw new Error('Missing immutable source and inspected visual evidence.');
}
const snapshots = path.join(root, 'frontend_web/e2e/frontend-appearance.spec.mjs-snapshots');
for (const name of expected) {
  const digest = createHash('sha256').update(readFileSync(path.join(directory, name))).digest('hex');
  if (digest !== manifest.files[name]) throw new Error(`Reviewed artifact checksum mismatch: ${name}`);
  if (!existsSync(path.join(snapshots, name))) throw new Error(`Approved-main reference missing: ${name}`);
}
if (!process.argv.includes('--check')) {
  for (const name of expected) copyFileSync(path.join(directory, name), path.join(snapshots, name));
}
console.log(`${process.argv.includes('--check') ? 'Validated' : 'Applied'} ten inspected desktop cancellation-navigation references. Phone references, date geometry, comparison thresholds and all assertions remain unchanged.`);
