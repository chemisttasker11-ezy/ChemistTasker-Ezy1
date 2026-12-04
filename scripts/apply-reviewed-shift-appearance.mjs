// Apply exactly two independently inspected Windows artifacts. Never capture or
// approve the current candidate here; all remaining visual gates stay strict.
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const directory = path.join(root, 'frontend_web/e2e/reviewed-appearance/shift-filters-20261130');
const manifest = JSON.parse(readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
const expected = ['shift-filters-dark-1440-chromium-win32.png', 'shift-filters-light-1440-chromium-win32.png'];
if (JSON.stringify(Object.keys(manifest.files).sort()) !== JSON.stringify(expected)) {
  throw new Error('The reviewed exception is limited to exactly two desktop shift-filter screenshots.');
}
if (manifest.reviewed_source !== '00eabc49a259c6506d65dd942570861928f5f4bd'
    || manifest.approved_main_source !== '25ef200f0c32b2b6fc764a4d05a648b604038794'
    || manifest.workflow_run !== 46370061773 || manifest.artifact_id !== 15354053171
    || manifest.artifact_sha256 !== '9a46d675ebf3c4fcc4993b5335ab3093694ff23c21f6e7bebdfc2a4d0703ddf9'
    || !existsSync(path.join(root, manifest.review))) {
  throw new Error('Missing immutable source and independent review evidence.');
}
const snapshots = path.join(root, 'frontend_web/e2e/frontend-appearance.spec.mjs-snapshots');
for (const name of expected) {
  const source = path.join(directory, name);
  const digest = createHash('sha256').update(readFileSync(source)).digest('hex');
  if (digest !== manifest.files[name]) throw new Error(`Reviewed artifact checksum mismatch: ${name}`);
  if (!existsSync(path.join(snapshots, name))) throw new Error(`Approved-main reference missing: ${name}`);
}
if (!process.argv.includes('--check')) {
  for (const name of expected) copyFileSync(path.join(directory, name), path.join(snapshots, name));
}
console.log(`${process.argv.includes('--check') ? 'Validated' : 'Applied'} exactly two reviewed desktop shift-filter references; the other 22 references and zero-difference gate are unchanged.`);
