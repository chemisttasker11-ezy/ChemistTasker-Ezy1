// Install only the four separately reviewed Windows Shift Centre references.
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const e2e = path.join(root, 'frontend_web/e2e');
const directory = path.join(e2e, 'reviewed-appearance/shift-empty-20261202');
const snapshots = path.join(e2e, 'frontend-appearance.spec.mjs-snapshots');
// Exact candidate 7ce461fb, Actions run 46814973207, artifact 15573671739.
// Review and archive receipts: docs/qa/grill-me-20261121/phase3/PHASE3_DESIGN_SYSTEM_AND_UI_REVIEW.md
const references = {
  'shift-filters-dark-1440-chromium-win32.png': '3d8579a532795f124884d05c0e214716a8f976e3f3418e40754bd3f270d1df15',
  'shift-filters-light-1440-chromium-win32.png': 'f3f44c3be92499f9b17b2d33fe51c9c1fa373f6763674e4f32a2283bb3cb0c5e',
  'shift-filters-dark-390-chromium-win32.png': '2ace54360ef8973258c9f1c0d062c578a04b8433a59f3f4f0ba6f514a2b28491',
  'shift-filters-light-390-chromium-win32.png': '476eaf8abd6655e4d79c5e38e849f1df127f98d512cff8f4d37faade147d181f',
};
for (const [name, expected] of Object.entries(references)) {
  const actual = createHash('sha256').update(readFileSync(path.join(directory, name))).digest('hex');
  if (actual !== expected) throw new Error(`Reviewed Shift Centre image checksum mismatch: ${name}`);
  readFileSync(path.join(snapshots, name)); // Never silently create a missing reference.
}
if (!process.argv.includes('--check')) {
  for (const name of Object.keys(references)) {
    copyFileSync(path.join(directory, name), path.join(snapshots, name));
  }
}
console.log(`${process.argv.includes('--check') ? 'Validated' : 'Applied'} four reviewed Windows Shift Centre references.`);
