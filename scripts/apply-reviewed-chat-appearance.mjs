// Apply four independently inspected Windows artifacts after the original main
// reference is captured. Never capture or approve the current candidate here.
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const directory = path.join(root, 'frontend_web/e2e/reviewed-appearance/chat-20261130');
const manifest = JSON.parse(readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
const expected = ['chat-dark-1440-chromium-win32.png', 'chat-dark-390-chromium-win32.png',
  'chat-light-1440-chromium-win32.png', 'chat-light-390-chromium-win32.png'].sort();
if (JSON.stringify(Object.keys(manifest.files).sort()) !== JSON.stringify(expected)) {
  throw new Error('The reviewed exception is limited to exactly four chat screenshots.');
}
if (manifest.reviewed_source !== '30facc8bf663f983959ac373a7c3810d45ff3473'
    || manifest.artifact_id !== 15320274528 || !existsSync(path.join(root, manifest.review))) {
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
console.log(`${process.argv.includes('--check') ? 'Validated' : 'Applied'} exactly four reviewed chat references; the other 20 main references and zero-difference gate are unchanged.`);
