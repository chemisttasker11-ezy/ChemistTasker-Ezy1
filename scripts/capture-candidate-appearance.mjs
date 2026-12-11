// Generate proposal evidence only. Never modify or use an approved snapshot as an output.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const e2e = join(root, 'frontend_web', 'e2e');
const original = join(e2e, 'frontend-appearance.spec.mjs');
const generated = join(e2e, 'frontend-candidate-appearance.capture.spec.mjs');
const output = join(root, 'ci-artifacts', 'windows-appearance-candidate-evidence');
const staging = output + '.incomplete';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
const aliases = ['invoices', 'invoice-review', 'pharmacy-overview', 'pharmacy-settings', 'chat', 'shift-filters'];
const planned = new Set(aliases.flatMap(name => ['light', 'dark'].flatMap(mode => [390, 1440].map(width => `${name}:${mode}:${width}`))));

function generateSpec() {
  const source = readFileSync(original, 'utf8').replace(/\r\n/g, '\n');
  assert.equal(digest(source), '9c74f66ec62bfa9799863d167a4316ba472751dbcc9687dd714066d714b003a0',
    'Update the independently reviewed candidate capture mapping if the normal appearance fixture changed');
  const comparator = readFileSync(join(e2e, 'support/appearanceComparison.mjs'), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(digest(comparator), 'b22914fc35ffff12af7db61dee935b0a8e89bf0771cff43f56699aa7bda01a9f',
    'The established comparator must remain independently controlled');
  const marker = "    const snapshotName = `${name}-${mode}-${width}.png`;";
  const index = source.indexOf(marker);
  assert.ok(index > 0);
  assert.ok(source.endsWith('  });\n}\n'));
  return "import { captureCandidateAppearance } from './support/candidateAppearanceCapture.mjs';\n"
    + source.slice(0, index).replace("import { assertAppearanceOutsideDateText } from './support/appearanceComparison.mjs';\n", '')
    + '    await captureCandidateAppearance(page, test.info(), name, mode, width);\n  });\n}\n';
}

function verifyPng(directory, image, allowed, viewport) {
  assert.ok(allowed.includes(image.file));
  const bytes = readFileSync(join(directory, image.file));
  assert.ok(bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')));
  assert.equal(bytes.readUInt32BE(16), viewport.width);
  assert.equal(bytes.readUInt32BE(20), viewport.height);
  assert.equal(digest(bytes), image.sha256);
}

const spec = generateSpec();
if (process.argv[2] === '--check') {
  assert.equal(process.argv.length, 3);
  const checked = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: spec, encoding: 'utf8' });
  assert.equal(checked.status, 0, checked.stderr);
  console.log('Candidate-only appearance capture derives from exact normal fixture and leaves approved comparisons unchanged.');
} else {
  assert.equal(process.argv.length, 2);
  assert.equal(process.platform, 'win32', 'Only Windows evidence may be collected by this command');
  const source = git('rev-parse', 'HEAD');
  const tree = git('rev-parse', 'HEAD^{tree}');
  assert.match(process.env.CT_APPEARANCE_SOURCE ?? '', /^[0-9a-f]{40}$/);
  assert.equal(source, process.env.CT_APPEARANCE_SOURCE, 'Capture only the explicit immutable target SHA');
  assert.equal(git('status', '--short', '--untracked-files=no'), '', 'Capture requires a clean tracked tree');
  assert.equal(process.env.CT_CAPTURE_APPROVED_SOURCE_BASELINE, undefined);
  assert.equal(process.env.CT_CAPTURE_SHIFT_BASELINE, undefined);
  assert.equal(process.env.PLAYWRIGHT_APP_ROOT, undefined);

  assert.ok(!existsSync(output), 'Existing completed evidence may not be replaced');
  mkdirSync(dirname(output), { recursive: true });
  mkdirSync(staging);
  // Exclusive creation prevents any prior generated capture or evidence from being overwritten.
  writeFileSync(generated, spec, { flag: 'wx' });
  try {
    const results = join(staging, 'results');
    const reportPath = join(staging, 'report.json');
    const result = spawnSync(process.execPath, ['run-tests.mjs', 'frontend-candidate-appearance.capture.spec.mjs',
      '--output', results, '--reporter=line,json', '--retries=0', '--workers=2'], {
      cwd: e2e, stdio: 'inherit', env: {
        ...process.env, CT_APPEARANCE_CANDIDATE_ONLY: '1', PLAYWRIGHT_JSON_OUTPUT_NAME: reportPath,
      },
    });
    assert.equal(result.status, 0, 'The proposal evidence capture failed; no completed bundle was published');
    const reportBytes = readFileSync(reportPath);
    const report = JSON.parse(reportBytes);
    assert.equal(report.stats.expected, 24);
    for (const key of ['unexpected', 'skipped', 'flaky']) assert.equal(report.stats[key], 0, key);

    const cases = [];
    for (const entry of readdirSync(results, { withFileTypes: true }).filter(item => item.isDirectory())) {
      const directory = join(results, entry.name);
      const fixture = JSON.parse(readFileSync(join(directory, 'fixture.json')));
      const id = `${fixture.name}:${fixture.mode}:${fixture.width}`;
      assert.ok(planned.delete(id), `Unplanned or duplicate fixture: ${id}`);
      assert.equal(fixture.title, `${fixture.name} ${fixture.mode} ${fixture.width}px keeps its appearance`);
      assert.equal(fixture.project, 'chromium');
      assert.deepEqual(fixture.viewport, { width: fixture.width, height: 960 });
      assert.equal(fixture.environment.timezone, 'Australia/Brisbane');
      assert.equal(fixture.environment.locale, 'en-AU');
      assert.equal(fixture.environment.pixelRatio, 1);
      verifyPng(directory, fixture.png, ['viewport.png'], fixture.viewport);
      const dates = fixture.width === 1440 && ['invoices', 'shift-filters'].includes(fixture.name);
      assert.equal(fixture.boxes.length, dates ? 2 : 0);
      const shift = fixture.name === 'shift-filters';
      if (shift) assert.equal(fixture.route, '/dashboard/pharmacist/shifts/community?workspace=internal&pharmacy_id=101');
      assert.equal(fixture.controls.length, shift && dates ? 2 : 0);
      for (const [index, control] of fixture.controls.entries()) {
        assert.equal(control.index, index);
        verifyPng(directory, control, [`date-${index + 1}.png`], fixture.viewport);
      }
      cases.push({ id, files: `results/${entry.name}`, ...fixture });
    }
    assert.equal(planned.size, 0, 'Capture did not return the complete exact fixture inventory');
    writeFileSync(join(staging, 'manifest.json'), JSON.stringify({
      schema: 1, status: 'proposed-only', source, tree, platform: process.platform,
      workflow_run: process.env.GITHUB_RUN_ID ?? null, run_attempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
      generated_spec_sha256: digest(spec),
      capture_helper_sha256: digest(readFileSync(join(e2e, 'support', 'candidateAppearanceCapture.mjs'))),
      test_report_sha256: digest(reportBytes),
      cases: cases.sort((left, right) => left.id.localeCompare(right.id)),
    }, null, 2) + '\n', { flag: 'wx' });
    // Only expose the final directory when all stable frames and evidence have been verified.
    assert.equal(git('status', '--short', '--untracked-files=no'), '', 'Capture changed tracked inputs');
    assert.ok(!existsSync(output), 'Existing completed evidence may not be replaced');
    renameSync(staging, output);
  } finally {
    rmSync(generated);
  }
}
