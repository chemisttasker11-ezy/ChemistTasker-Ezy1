// Reproduce six reviewed references from a fixed public source, never this candidate.
// The normal 24-case acceptance spec and its comparison options are unchanged.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [phase, referenceArg, reportArg] = process.argv.slice(2);
assert.ok(['prepare', 'apply'].includes(phase) && referenceArg && (phase !== 'apply' || reportArg),
  'Expected prepare|apply, isolated reference root and (for apply) its execution report.');
const candidate = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reference = path.resolve(referenceArg);
assert.notEqual(reference, candidate, 'References cannot come from the candidate worktree.');
const source = '82bdd4c1c2bda55204a7a10141bd16cd02e284b3';
const parent = '823eef17c923f11494e24af638bfaf00ff2a4988';
const tree = 'cdb7a238b45b48078ec74cd9e8a6eb1e811fc9d4';
const git = (...args) => execFileSync('git', ['-C', reference, ...args], { encoding: 'utf8' }).trim();
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
assert.equal(git('rev-parse', 'HEAD'), source);
assert.equal(git('rev-parse', 'HEAD^{tree}'), tree);
assert.equal(git('rev-parse', 'HEAD^'), parent);
assert.equal(git('diff', '--name-only', 'HEAD'), '', 'The fixed reference source must stay clean.');
assert.deepEqual(git('diff', '--name-only', parent, source).split('\n').sort(), [
  'frontend_web/e2e/frontend-dashboard-contrast.spec.mjs',
  'frontend_web/src/layouts/DashboardSideNav.tsx',
  'frontend_web/src/layouts/DashboardTopShell.tsx',
]);
const views = ['chat', 'invoice-review', 'invoices', 'pharmacy-overview', 'pharmacy-settings', 'shift-filters'];
const selected = views.map(view => `${view}-dark-1440-chromium-win32.png`).sort();
const all = views.flatMap(view => ['dark', 'light'].flatMap(mode => [390, 1440]
  .map(width => `${view}-${mode}-${width}-chromium-win32.png`))).sort();
const e2e = path.join(reference, 'frontend_web/e2e');
const spec = 'frontend-dark-shell-reference.capture.spec.mjs';
const original = readFileSync(path.join(e2e, 'frontend-appearance.spec.mjs'), 'utf8');
assert.equal(digest(original), 'aeadc4fd9afcab0169282e40b74f4d5831479f1bd94e28d5b0b7a900121716a5');
const boundary = original.indexOf('    const snapshotName = ');
assert.ok(boundary > 0 && boundary === original.lastIndexOf('    const snapshotName = '));
// Preserve the fixed source's complete readiness, clock, fixture and geometry
// assertions. The separate spec has its own new snapshot directory, so no
// tracked golden in either worktree is generated or overwritten here.
const capture = original.slice(0, boundary) + `    const snapshotName = \`\${name}-\${mode}-\${width}.png\`;
    await expect(page).toHaveScreenshot(snapshotName, { animations: 'disabled', caret: 'hide', maxDiffPixels: 0 });
  });
}
`;
const generated = path.join(e2e, spec);
const proposals = path.join(e2e, `${spec}-snapshots`);
if (phase === 'prepare') {
  assert.ok(!existsSync(generated) && !existsSync(proposals), 'Use a fresh isolated reference worktree.');
  writeFileSync(generated, capture, { flag: 'wx' });
  console.log(`REVIEWED_DARK_SHELL_SOURCE=${source} TREE=${tree}; capture only the six dark 1440px cases.`);
} else {
  assert.equal(readFileSync(generated, 'utf8'), capture, 'The fixed-source capture spec changed.');
  const report = JSON.parse(readFileSync(reportArg, 'utf8'));
  for (const [key, expected] of Object.entries({ expected: 6, unexpected: 0, skipped: 0, flaky: 0 })) {
    assert.equal(report.stats[key], expected, `Invalid reference execution: ${key}`);
  }
  assert.equal(report.errors?.length || 0, 0);
  const observed = [];
  function visit(suite) {
    for (const item of suite.specs || []) for (const test of item.tests) {
      assert.equal(test.projectName, 'chromium');
      assert.equal(test.results.length, 1); assert.equal(test.results[0].status, 'passed');
      assert.equal(test.results[0].retry, 0); observed.push(item.title);
    }
    for (const child of suite.suites || []) visit(child);
  }
  for (const suite of report.suites || []) visit(suite);
  assert.deepEqual(observed.sort(), views.map(view => `${view} dark 1440px keeps its appearance`).sort());
  assert.deepEqual(readdirSync(proposals).sort(), selected, 'Only six reference PNGs are allowed.');
  const snapshots = path.join(candidate, 'frontend_web/e2e/frontend-appearance.spec.mjs-snapshots');
  assert.deepEqual(readdirSync(snapshots).sort(), all, 'The complete existing 24-image reference is required.');
  const untouched = all.filter(name => !selected.includes(name));
  const before = Object.fromEntries(untouched.map(name => [name, digest(readFileSync(path.join(snapshots, name)))]));
  const retained = path.join(candidate, 'ci-artifacts/reviewed-dark-shell-reference');
  assert.ok(!existsSync(retained), 'Use a fresh reference evidence directory.');
  for (const name of selected) {
    const input = path.join(proposals, name), bytes = readFileSync(input);
    assert.ok(lstatSync(input).isFile() && !lstatSync(input).isSymbolicLink() && bytes.length >= 33 && bytes.length <= 2 * 1024 * 1024);
    assert.ok(bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
    assert.equal(bytes.readUInt32BE(8), 13); assert.equal(bytes.toString('ascii', 12, 16), 'IHDR');
    assert.equal(bytes.readUInt32BE(16), 1440); assert.equal(bytes.readUInt32BE(20), 960);
    assert.ok(lstatSync(path.join(snapshots, name)).isFile() && !lstatSync(path.join(snapshots, name)).isSymbolicLink());
  }
  for (const name of selected) copyFileSync(path.join(proposals, name), path.join(snapshots, name));
  const after = Object.fromEntries(untouched.map(name => [name, digest(readFileSync(path.join(snapshots, name)))]));
  assert.deepEqual(after, before, 'A reference outside the reviewed six-image scope changed.');
  mkdirSync(retained, { recursive: true });
  const appliedHashes = {};
  for (const name of selected) {
    copyFileSync(path.join(snapshots, name), path.join(retained, name));
    appliedHashes[name] = digest(readFileSync(path.join(retained, name)));
    assert.equal(appliedHashes[name], digest(readFileSync(path.join(proposals, name))));
  }
  const receipt = { schema_version: 1,
    candidate_source: execFileSync('git', ['-C', candidate, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    candidate_tree: execFileSync('git', ['-C', candidate, 'rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim(),
    reviewed_source: source, reviewed_tree: tree, reviewed_parent: parent,
    appearance_spec_sha256: digest(original), capture_spec_sha256: digest(capture),
    applied: selected, applied_reference_hashes: appliedHashes,
    reference_execution: { expected: 6, unexpected: 0, skipped: 0, flaky: 0, errors: 0,
      tests: observed.map(title => ({ title, project: 'chromium', status: 'passed', attempts: 1, retry: 0 })) },
    untouched_reference_hashes: after, execution_report_sha256: digest(readFileSync(reportArg)),
    acceptance: 'The unchanged 24-case candidate comparison must run next.' };
  writeFileSync(path.join(retained, 'reference-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  assert.deepEqual(readdirSync(retained).sort(), [...selected, 'reference-receipt.json'].sort());
  console.log(JSON.stringify(receipt));
}
