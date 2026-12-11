// Rebuild only the approved desktop navigation delta on the independent fixed
// reference source. Never capture the candidate or alter its 24-case comparator.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireE2E = createRequire(path.join(root, 'frontend_web/e2e/package.json'));
const { PNG } = requireE2E('pngjs');
const { default: pixelmatch } = await import(pathToFileURL(requireE2E.resolve('pixelmatch')).href);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
// Windows may check out these unchanged .mjs files with CRLF. Normalize only
// that Git line-ending conversion; whitespace, lone CR and content still bind.
export const normalizedSourceDigest = bytes => digest(Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8'));
const blob = bytes => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const git = (directory, ...args) => execFileSync('git', ['-C', directory, ...args], { encoding: 'utf8' }).trim();
export const referenceIdentity = Object.freeze({
  source: '82bdd4c1c2bda55204a7a10141bd16cd02e284b3',
  tree: 'cdb7a238b45b48078ec74cd9e8a6eb1e811fc9d4',
  parent: '823eef17c923f11494e24af638bfaf00ff2a4988',
});
const navigationSource = '16dfed7d3b98104a84003f7517a8aa2661dd2a98';
const navigationSourceTree = 'c1583222fe8383d8a2d1d7d97bbf6e57f49f2541';
const navigationPath = 'frontend_web/src/navigation.tsx';
const navigationBefore = '836162fc798498f7e3c07fe019a49a3e9b8f8c3e';
const navigationAfter = 'cc01a16d58da32adab98926861b6126f6c7a31df';
const originalSpecHash = 'aeadc4fd9afcab0169282e40b74f4d5831479f1bd94e28d5b0b7a900121716a5';
// The live comparison explicitly opens the reviewed Internal specimens; the fixed reference still uses the original spec.
const candidateSpecHash = '9c74f66ec62bfa9799863d167a4316ba472751dbcc9687dd714066d714b003a0';
export const views = ['chat', 'invoice-review', 'invoices', 'pharmacy-overview', 'pharmacy-settings', 'shift-filters'];
const selected = views.flatMap(view => ['dark', 'light'].map(mode => `${view}-${mode}-1440-chromium-win32.png`)).sort();
const all = views.flatMap(view => ['dark', 'light'].flatMap(mode => [390, 1440]
  .map(width => `${view}-${mode}-${width}-chromium-win32.png`))).sort();
const spec = 'frontend-leave-navigation-reference.capture.spec.mjs';

export function assertReferenceIdentity(identity) {
  assert.deepEqual(identity, referenceIdentity, 'Only the independently reviewed fixed source is permitted.');
}

export function validateCaptureReport(report, referenceE2E) {
  assert.equal(path.resolve(report.config.rootDir), path.resolve(referenceE2E), 'Capture must execute in the independent reference worktree.');
  assert.equal(path.resolve(report.config.configFile), path.resolve(referenceE2E, 'playwright.config.mjs'));
  for (const argument of [spec, '--update-snapshots=all', '--retries=0']) assert.ok(report.config.argv.includes(argument));
  assert.equal(report.config.updateSnapshots, 'all', 'The resolved report must prove explicit proposal capture.');
  for (const [key, expected] of Object.entries({ expected: 12, unexpected: 0, skipped: 0, flaky: 0 })) {
    assert.equal(report.stats?.[key], expected, `Invalid reference execution: ${key}`);
  }
  assert.equal(report.errors?.length || 0, 0, 'Reference capture reported an execution error.');
  const observed = [];
  function visit(suite) {
    for (const item of suite.specs || []) for (const test of item.tests || []) {
      assert.equal(test.projectName, 'chromium');
      assert.equal(test.results.length, 1); assert.equal(test.results[0].status, 'passed');
      assert.equal(test.results[0].retry, 0); observed.push(item.title);
    }
    for (const child of suite.suites || []) visit(child);
  }
  for (const suite of report.suites || []) visit(suite);
  assert.deepEqual(observed.sort(), views.flatMap(view => ['dark', 'light']
    .map(mode => `${view} ${mode} 1440px keeps its appearance`)).sort());
  return observed;
}

// These are the unchanged existing native date-glyph rectangles. This preparation
// check inspects the complete diff; it adds no mask to the live candidate gate.
const dateGeometry = {
  invoices: [{ x: 1033, y: 594, width: 170, height: 40.125 }, { x: 1215, y: 594, width: 170, height: 40.125 }],
  'shift-filters': [{ x: 386, y: 964.9375, width: 278, height: 40 }, { x: 386, y: 1014.9375, width: 278, height: 40 }],
};
export function inspectReferenceDelta(actualBuffer, expectedBuffer, view) {
  assert.ok(views.includes(view));
  const actual = PNG.sync.read(actualBuffer), expected = PNG.sync.read(expectedBuffer);
  for (const image of [actual, expected]) {
    assert.equal(image.width, 1440); assert.equal(image.height, 960);
  }
  for (const box of dateGeometry[view] || []) {
    const left = Math.round(box.x + 14), top = Math.round(box.y + 10);
    for (let y = top; y < Math.min(top + 20, actual.height); y++) for (let x = left; x < left + 106; x++) {
      const offset = (y * actual.width + x) * 4;
      actual.data.fill(0, offset, offset + 4); expected.data.fill(0, offset, offset + 4);
    }
  }
  const diff = new PNG({ width: 1440, height: 960 });
  const pixels = pixelmatch(actual.data, expected.data, diff.data, 1440, 960, { threshold: 0.2, diffMask: true });
  assert.ok(pixels > 0, 'The independently generated reference must include the reviewed navigation delta.');
  const firstY = ['invoice-review', 'pharmacy-overview', 'pharmacy-settings'].includes(view) ? 636 : 536;
  let minX = 1440, minY = 960, maxX = -1, maxY = -1;
  for (let y = 0; y < 960; y++) for (let x = 0; x < 1440; x++) {
    if (!diff.data[(y * 1440 + x) * 4 + 3]) continue;
    assert.ok(x >= 12 && x < 264 && y >= firstY && y < 897,
      `Unreviewed ${view} reference difference at ${x},${y}; main content, upper shell and footer must remain unchanged.`);
    minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  return { pixels, bounds: [minX, minY, maxX, maxY], diff: PNG.sync.write(diff) };
}

function checkedPng(file) {
  const stat = lstatSync(file), bytes = readFileSync(file);
  assert.ok(stat.isFile() && !stat.isSymbolicLink() && bytes.length >= 33 && bytes.length <= 2 * 1024 * 1024);
  assert.ok(bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
  assert.equal(bytes.readUInt32BE(8), 13); assert.equal(bytes.toString('ascii', 12, 16), 'IHDR');
  assert.equal(bytes.readUInt32BE(16), 1440); assert.equal(bytes.readUInt32BE(20), 960);
  return bytes;
}

function run([phase, referenceArg, reportArg, ...extra]) {
  assert.ok(!extra.length && ['prepare', 'apply'].includes(phase) && referenceArg && (phase !== 'apply' || reportArg),
    'Expected prepare|apply, fixed reference worktree and (for apply) its execution report.');
  const reference = realpathSync(referenceArg);
  assert.notEqual(reference, realpathSync(root), 'The candidate cannot generate its own reference.');
  assertReferenceIdentity({ source: git(reference, 'rev-parse', 'HEAD'), tree: git(reference, 'rev-parse', 'HEAD^{tree}'),
    parent: git(reference, 'rev-parse', 'HEAD^') });
  const captureNames = ['frontend-dark-shell-reference.capture.spec.mjs', spec];
  for (const file of git(reference, 'ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean)) {
    assert.ok(captureNames.some(name => file === `frontend_web/e2e/${name}` || file.startsWith(`frontend_web/e2e/${name}-snapshots/`)),
      `Unexpected untracked reference input: ${file}`);
  }
  assert.equal(normalizedSourceDigest(readFileSync(path.join(root, 'frontend_web/e2e/frontend-appearance.spec.mjs'))), candidateSpecHash,
    'The reviewed 24-case candidate comparator and readiness checks must remain unchanged.');
  assert.equal(normalizedSourceDigest(readFileSync(path.join(root, 'frontend_web/e2e/support/appearanceComparison.mjs'))),
    'b22914fc35ffff12af7db61dee935b0a8e89bf0771cff43f56699aa7bda01a9f', 'Existing date geometry and comparison rules must remain unchanged.');
  assert.equal(git(root, 'rev-parse', `${navigationSource}^{tree}`), navigationSourceTree);
  const approvedNavigation = execFileSync('git', ['-C', root, 'show', `${navigationSource}:${navigationPath}`]);
  assert.equal(blob(approvedNavigation), navigationAfter, 'The published navigation overlay changed.');
  const originalNavigation = execFileSync('git', ['-C', reference, 'show', `HEAD:${navigationPath}`]);
  assert.equal(blob(originalNavigation), navigationBefore);
  assert.equal(git(root, 'diff', '--numstat', referenceIdentity.source, navigationSource, '--', navigationPath), `5\t0\t${navigationPath}`);
  const navigationFile = path.join(reference, navigationPath);
  assert.ok(lstatSync(navigationFile).isFile() && !lstatSync(navigationFile).isSymbolicLink());
  const e2e = path.join(reference, 'frontend_web/e2e');
  const original = readFileSync(path.join(e2e, 'frontend-appearance.spec.mjs'), 'utf8');
  assert.equal(digest(original), originalSpecHash);
  const boundary = original.indexOf('    const snapshotName = ');
  assert.ok(boundary > 0 && boundary === original.lastIndexOf('    const snapshotName = '));
  const capture = original.slice(0, boundary) + `    // The source-bound overlay adds this exact existing destination only.
    await expect(page.getByRole('button', { name: 'Leave balances', exact: true, includeHidden: true })).toBeVisible();
    const snapshotName = \`\${name}-\${mode}-\${width}.png\`;
    await expect(page).toHaveScreenshot(snapshotName, { animations: 'disabled', caret: 'hide', maxDiffPixels: 0 });
  });
}
`;
  const generated = path.join(e2e, spec), proposals = path.join(e2e, `${spec}-snapshots`);
  if (phase === 'prepare') {
    assert.equal(git(reference, 'diff', '--name-only', 'HEAD'), '', 'The fixed source must be clean before the navigation overlay.');
    assert.equal(blob(readFileSync(navigationFile)), navigationBefore);
    assert.ok(!existsSync(generated) && !existsSync(proposals), 'Use a fresh navigation proposal capture.');
    writeFileSync(navigationFile, approvedNavigation);
    writeFileSync(generated, capture, { flag: 'wx' });
    console.log(`LEAVE_NAV_REFERENCE_SOURCE=${referenceIdentity.source}; exact navigation ${navigationBefore} -> ${navigationAfter}; capture only 12 desktop proposals.`);
    return;
  }
  assert.deepEqual(git(reference, 'diff', '--name-only', 'HEAD').split('\n'), [navigationPath], 'Only the fixed five-row navigation overlay is permitted.');
  assert.equal(blob(readFileSync(navigationFile)), navigationAfter);
  assert.equal(readFileSync(generated, 'utf8'), capture, 'The fixed-source capture spec changed.');
  const reportBytes = readFileSync(reportArg), observed = validateCaptureReport(JSON.parse(reportBytes), e2e);
  assert.deepEqual(readdirSync(proposals).sort(), selected, 'Exactly the 12 desktop proposals are required.');
  const snapshots = path.join(root, 'frontend_web/e2e/frontend-appearance.spec.mjs-snapshots');
  assert.deepEqual(readdirSync(snapshots).sort(), all, 'The complete original 24-reference inventory is required.');
  const untouched = all.filter(name => !selected.includes(name));
  const phoneHashes = Object.fromEntries(untouched.map(name => [name, digest(readFileSync(path.join(snapshots, name)))]));
  const reviewed = {};
  for (const name of selected) {
    const previous = checkedPng(path.join(snapshots, name)), proposal = checkedPng(path.join(proposals, name));
    const view = views.find(value => name.startsWith(`${value}-`) && /^(dark|light)-1440-/.test(name.slice(value.length + 1)));
    const comparison = inspectReferenceDelta(proposal, previous, view);
    reviewed[name] = { previous, proposal, ...comparison };
  }
  // No candidate golden is written until all source, report, finite-inventory and
  // complete-image difference controls have passed for every proposed reference.
  const retained = path.join(root, 'ci-artifacts/reviewed-leave-navigation-reference');
  assert.ok(!existsSync(retained), 'Use a fresh retained reference directory.');
  for (const sub of ['previous', 'proposed', 'diff']) mkdirSync(path.join(retained, sub), { recursive: true });
  const images = {};
  for (const [name, row] of Object.entries(reviewed)) {
    writeFileSync(path.join(retained, 'previous', name), row.previous);
    writeFileSync(path.join(retained, 'proposed', name), row.proposal);
    writeFileSync(path.join(retained, 'diff', name), row.diff);
    images[name] = { previous_sha256: digest(row.previous), proposed_sha256: digest(row.proposal),
      diff_sha256: digest(row.diff), differing_pixels: row.pixels, bounds: row.bounds };
  }
  for (const name of selected) {
    copyFileSync(path.join(proposals, name), path.join(snapshots, name));
    assert.equal(digest(readFileSync(path.join(snapshots, name))), images[name].proposed_sha256);
  }
  assert.deepEqual(Object.fromEntries(untouched.map(name => [name, digest(readFileSync(path.join(snapshots, name)))])), phoneHashes);
  const receipt = { schema_version: 1, candidate_source: git(root, 'rev-parse', 'HEAD'), candidate_tree: git(root, 'rev-parse', 'HEAD^{tree}'),
    independent_reference: referenceIdentity, navigation_source: navigationSource, navigation_source_tree: navigationSourceTree,
    navigation_before: navigationBefore, navigation_after: navigationAfter, original_spec_sha256: originalSpecHash,
    capture_spec_sha256: digest(capture), execution_report_sha256: digest(reportBytes), captured_tests: observed,
    images, unchanged_phone_hashes: phoneHashes,
    acceptance: 'Independent proposals passed bounded reference controls. The untouched 24-case candidate comparison must run next; this is not its result.' };
  writeFileSync(path.join(retained, 'reference-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(receipt));
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) run(process.argv.slice(2));
