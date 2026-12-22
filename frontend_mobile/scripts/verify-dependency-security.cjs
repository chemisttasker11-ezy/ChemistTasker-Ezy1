const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { existsSync, readdirSync, readFileSync } = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const manifest = require('./dependency-security-integrity.json');
const mobileRequire = createRequire(path.join(root, 'package.json'));

function verifyInstalled() {
  for (const [relative, expected] of Object.entries(manifest.files)) {
    // Source files may use CRLF after a Windows checkout; compare identical code.
    const source = readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');
    const actual = createHash('sha256').update(source).digest('hex');
    assert.equal(actual, expected, `Missing or modified security patch: ${relative}`);
  }
  assert.equal(mobileRequire('@grpc/grpc-js/package.json').version, '1.13.6');
  for (const folder of [...appSourceFolders.map(name => path.join(root, name)), path.resolve(root, '..', 'shared-core')]) {
    assertSvgCssNotBundled(folder);
  }
  const svgDir = path.dirname(mobileRequire.resolve('react-native-svg/package.json'));
  for (const entry of ['lib/module/index.js', 'lib/commonjs/index.js']) {
    assert.doesNotMatch(readFileSync(path.join(svgDir, entry), 'utf8'), /\.\/css['"\/]/, `react-native-svg main entry now loads css: ${entry}`);
  }
  // Metro 0.87 (root 0.87.2; Expo's bundler @expo/metro 58.1 ships metro 0.88.1, same Assets/imageSize code) reads image bytes with its own fingerprinted dimension parser.
  // SDK 56: @expo/xcpretty (Podfile.lock parser) is the js-yaml consumer; every locked copy stays on 4.3.2.
  const yamlRequire = createRequire(mobileRequire.resolve('@expo/xcpretty/package.json'));
  assert.equal(yamlRequire('js-yaml/package.json').version, '4.3.2');
  const lock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  const yamlCopies = Object.entries(lock.packages).filter(([entry]) => entry.endsWith('node_modules/js-yaml'));
  assert.deepEqual(yamlCopies.map(([entry, meta]) => [entry, meta.version]), [['node_modules/js-yaml', '4.3.2']]);
  // New GHSA-q3jh-wrc6-jgq8 security release: reject stale redirect clients.
  assert.equal(mobileRequire('follow-redirects/package.json').version, '1.16.2');
  assert.equal(lock.packages['node_modules/follow-redirects'].version, '1.16.2');
  // GHSA-ghv9-86vm-4v8m: 7.1.2 also preserves Windows Gradle batch-file paths.
  assert.equal(mobileRequire('cross-spawn/package.json').version, '7.1.2');
  const spawnCopies = Object.entries(lock.packages).filter(([entry]) => entry.endsWith('node_modules/cross-spawn'));
  assert.deepEqual(spawnCopies.map(([entry, meta]) => [entry, meta.version]), [['node_modules/cross-spawn', '7.1.2']]);
  assert.deepEqual(findInstalledCopies(['cross-spawn'], root), [path.join(root, 'node_modules/cross-spawn')]);
  for (const [entry, meta] of Object.entries(lock.packages)) {
    if (!meta.dependencies?.['cross-spawn']) continue;
    const consumerRequire = createRequire(path.join(root, entry, 'package.json'));
    assert.equal(consumerRequire.resolve('cross-spawn'), mobileRequire.resolve('cross-spawn'), entry);
  }
  // Security-only transitive upgrades, scoped to Expo's build-time tooling.
  assert.equal(mobileRequire('node-forge/package.json').version, '1.4.4');
  assert.equal(lock.packages['node_modules/node-forge'].version, '1.4.4');
  // Verify the actual runtime and build-time copies without flattening the two ws majors.
  const compatibleSecurityVersions = {
    terser: ['5.51.3'], 'websocket-driver': ['0.8.3'], ws: ['7.5.14', '8.23.0'],
  };
  for (const [name, versions] of Object.entries(compatibleSecurityVersions)) {
    const locked = Object.entries(lock.packages)
      .filter(([entry]) => entry.endsWith(`node_modules/${name}`))
      .map(([entry, meta]) => [entry, meta.version]);
    assert.deepEqual([...new Set(locked.map(([, version]) => version))].sort(), [...versions].sort(), name);
    const installed = findInstalledCopies([name], root).map(entry => [
      path.relative(root, entry).split(path.sep).join('/'),
      JSON.parse(readFileSync(path.join(entry, 'package.json'), 'utf8')).version,
    ]);
    assert.deepEqual(installed.sort(), locked.sort(), `Stale or missing ${name} copy`);
  }
  // GHSA-qxr8-q827-836c: @expo/cli 58.1.23 and @expo/fingerprint 0.22 no longer use glob at all, so the
  // only copy left is expo-mcp's dev-only 11.1.0. Fingerprint's own minimatch stays on the patched 11.0.10.
  for (const consumer of ['@expo/cli', '@expo/fingerprint']) {
    assert.equal('glob' in (mobileRequire(`${consumer}/package.json`).dependencies ?? {}), false, consumer);
  }
  const fingerprintRequire = createRequire(mobileRequire.resolve('@expo/fingerprint/package.json'));
  assert.equal(fingerprintRequire('minimatch/package.json').version, '11.0.10');
  assert.equal(lock.packages['node_modules/@expo/fingerprint/node_modules/minimatch'].version, '11.0.10');
  const globCopies = Object.entries(lock.packages).filter(([entry]) => entry.endsWith('node_modules/glob'));
  assert.deepEqual(globCopies.map(([entry, meta]) => [entry, meta.version]), [
    ['node_modules/expo-mcp/node_modules/glob', '11.1.0'],
  ]);
  assert.deepEqual(findInstalledCopies(['glob'], root).map(entry => [
    path.relative(root, entry).split(path.sep).join('/'),
    JSON.parse(readFileSync(path.join(entry, 'package.json'), 'utf8')).version,
  ]).sort(), globCopies.map(([entry, meta]) => [entry, meta.version]).sort());
  // @expo/cli itself uses picomatch, not minimatch.
  assert.equal('minimatch' in mobileRequire('@expo/cli/package.json').dependencies, false);
  assertNoStaleCopies();
  assert.equal(lock.packages['node_modules/minimatch'].version, '3.1.5');
  assert.equal(mobileRequire('minimatch/package.json').version, '3.1.5');
  assert.equal(lock.packages['node_modules/@isaacs/nonrecursive-glob-match'].version, '1.1.0');
  assert.equal(lock.packages['node_modules/qs'].version, '6.16.1');
  assert.equal(mobileRequire('qs/package.json').version, '6.16.1');
  const placesRequire = createRequire(mobileRequire.resolve('react-native-google-places-autocomplete/package.json'));
  assert.equal(placesRequire.resolve('qs'), mobileRequire.resolve('qs'));
  // SDK 58 @expo/config dropped deepmerge; formik (2.2.1) and Paper's theme provider (3.3.0) are forced onto
  // the single patched root 4.3.1 by the package.json override.
  const expoConfigs = Object.keys(lock.packages).filter(entry => entry.endsWith('node_modules/@expo/config'));
  assert.ok(expoConfigs.length, '@expo/config is missing');
  for (const entry of expoConfigs) assert.equal(lock.packages[entry].dependencies?.deepmerge, undefined, entry);
  const deepmergeCopies = Object.entries(lock.packages).filter(([entry]) => entry.endsWith('node_modules/deepmerge'));
  assert.deepEqual(deepmergeCopies.map(([entry, meta]) => [entry, meta.version]), [['node_modules/deepmerge', '4.3.1']]);
  assert.equal(mobileRequire('deepmerge/package.json').version, '4.3.1');
  for (const consumer of ['formik', '@callstack/react-theme-provider']) {
    const consumerRequire = createRequire(mobileRequire.resolve(`${consumer}/package.json`));
    assert.equal(consumerRequire.resolve('deepmerge'), mobileRequire.resolve('deepmerge'), consumer);
  }

  // CVE-2026-93753 has no fixed upstream deepmerge release. The local patch
  // drops __proto__ in both mergeObject write loops, matching the upstream
  // proposed remediation while preserving every other key's legacy behavior.
  const deepmerge = mobileRequire('deepmerge');
  const malicious = JSON.parse('{ "__proto__": { "isAdmin": true } }');
  const nullTarget = Object.create(null);
  nullTarget.debug = false;
  const merged = deepmerge(nullTarget, malicious);
  assert.equal(Object.getPrototypeOf(merged), Object.prototype);
  assert.equal(merged.isAdmin, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(merged, '__proto__'), false);
  assert.equal(merged.debug, false);
  assert.equal({}.isAdmin, undefined);

  // expo-mcp 0.2.4 introduced dev-only ajv requiring fast-uri; package.json override pins it to 3.1.9.
  assert.equal(mobileRequire('fast-uri/package.json').version, '3.1.9');
  const fastUriCopies = Object.entries(lock.packages).filter(([entry]) => entry.endsWith('node_modules/fast-uri'));
  assert.deepEqual(fastUriCopies.map(([entry, meta]) => [entry, meta.version]), [['node_modules/fast-uri', '3.1.9']]);
  const installedFastUri = findInstalledCopies(['fast-uri'], root);
  assert.ok(installedFastUri.length > 0, 'fast-uri is not installed');
  for (const copyDir of installedFastUri) {
    assert.equal(JSON.parse(readFileSync(path.join(copyDir, 'package.json'), 'utf8')).version, '3.1.9');
  }

  // SDK 55 dropped image-size (Metro parses dimensions itself) and undici: any returning
  // copy fails here until its pin (package.json overrides) and checks are reviewed again. SDK 56 dropped
  // @istanbuljs/load-nyc-config, whose js-yaml 3 range the 4.3.2 override forced across a major. SDK 58
  // expo-router parses queries with URLSearchParams, dropping query-string and its decode-uri-component.
  const gone = [
    'sprintf-js', 'image-size', 'undici', '@istanbuljs/load-nyc-config', 'query-string', 'decode-uri-component',
  ];
  for (const name of gone) {
    assert.equal(Object.keys(lock.packages).some(entry => entry.endsWith(`node_modules/${name}`)), false, `${name} is back`);
  }
  assertNotInstalled(gone);
  return lock;
}

// A stale copy left in node_modules (top level or nested) must fail even when the lockfile is clean.
function assertNotInstalled(names, dir = root) {
  const appRequire = createRequire(path.join(dir, 'package.json'));
  for (const name of names) {
    assert.throws(() => appRequire.resolve(`${name}/package.json`), { code: 'MODULE_NOT_FOUND' }, `${name} is installed`);
  }
  assert.deepEqual(findInstalledCopies(names, dir), [], 'Removed packages are installed');
}

function findInstalledCopies(names, dir) {
  const found = [];
  (function walk(packageDir) {
    const modules = path.join(packageDir, 'node_modules');
    if (!existsSync(modules)) return;
    for (const name of names) if (existsSync(path.join(modules, name))) found.push(path.join(modules, name));
    for (const entry of readdirSync(modules, { withFileTypes: true })) {
      // Real directories only: workspace symlinks would loop back into the tree.
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const entryDir = path.join(modules, entry.name);
      if (!entry.name.startsWith('@')) { walk(entryDir); continue; }
      for (const scoped of readdirSync(entryDir, { withFileTypes: true })) {
        if (scoped.isDirectory()) walk(path.join(entryDir, scoped.name));
      }
    }
  })(dir);
  return found;
}

// Reject the old CLI helper, while permitting exactly the version now required
// by patched glob. Other copies retain their independently verified contracts.
const staleCopies = ['node_modules/@expo/cli/node_modules/minimatch'];
function assertNoStaleCopies(dir = root) {
  const found = [
    ...staleCopies.filter(relative => {
      const location = path.join(dir, relative);
      if (!existsSync(location)) return false;
      try { return JSON.parse(readFileSync(path.join(location, 'package.json'), 'utf8')).version !== '11.0.10'; }
      catch { return true; }
    }),
    ...findInstalledCopies(['deepmerge'], dir).filter(entry => entry !== path.join(dir, 'node_modules/deepmerge')),
  ];
  assert.deepEqual(found, [], `Stale nested copies are installed:\n${found.join('\n')}`);
}

// domutils 3.2.2 (deep-nesting DoS advisories) is reached only through react-native-svg/css -> css-select 5.
// The fixed domutils 4 is ESM-only and breaks css-select 5, and react-native-svg 15.16.2 (latest) still asks
// for css-select 5. The app never imports the CSS entry, so domutils never ships. Keep it that way until
// react-native-svg moves to a css-select that uses domutils 4.1+, then drop this guard and the accepted advisories.
const svgCssImport = /['"](?:react-native-svg\/css|css-select|domutils)(?:\/[^'"]*)?['"]/;
const appSourceFolders = ['app', 'components', 'config', 'constants', 'context', 'features', 'hooks', 'plugins', 'roles', 'utils'];
function assertSvgCssNotBundled(dir = root) {
  const found = [];
  (function walk(folder) {
    if (!existsSync(folder)) return;
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (/\.[cm]?[jt]sx?$/.test(entry.name) && svgCssImport.test(readFileSync(file, 'utf8'))) found.push(file);
    }
  })(dir);
  assert.deepEqual(found, [], `App code imports the SVG CSS path, which would ship vulnerable domutils:\n${found.join('\n')}`);
}

function verifyAudit(report) {
  assert.equal(report.auditReportVersion, 2, 'Unexpected npm audit report format');
  assert.ok(report.vulnerabilities && report.metadata, 'Incomplete npm audit report');
  const patched = {
    'https://github.com/advisories/GHSA-vfj7-8cjw-p6xm': 'braces',
    // No upstream fixed release: both shipped builds are fingerprinted above.
    'https://github.com/advisories/GHSA-gcqx-w48m-w2h4': 'deepmerge',
    // Flagged as <11.0.1, but the flaw is firstPhasePreProcess (optimizationLevel >= 2), which 3.1.5 lacks.
    // Only the single fingerprinted 3.1.5 copy (old glob 7 consumers, build tooling) is accepted.
    'https://github.com/advisories/GHSA-g3hv-75wg-m249': 'minimatch',
    // Not shipped: only react-native-svg/css reaches domutils, and assertSvgCssNotBundled keeps app code off it.
    'https://github.com/advisories/GHSA-42h4-gpjh-8xhf': 'domutils',
    'https://github.com/advisories/GHSA-qx47-vpjg-465w': 'domutils',
    'https://github.com/advisories/GHSA-f3vc-4w2g-4762': 'domutils',
    'https://github.com/advisories/GHSA-5pwf-qwq7-cwxj': 'domutils',
    'https://github.com/advisories/GHSA-pvqx-4ghw-x6gp': 'domutils',
    'https://github.com/advisories/GHSA-67qx-9g9r-35qr': 'domutils',
  };
  const seenAdvisories = new Set();
  const unresolved = new Set();
  function leaves(name, active = new Set()) {
    if (active.has(name)) return new Set();
    const finding = report.vulnerabilities[name];
    assert.ok(finding && Array.isArray(finding.via) && finding.via.length, `Missing advisory details: ${name}`);
    const next = new Set(active).add(name);
    return new Set(finding.via.flatMap(via => typeof via === 'string' ? [...leaves(via, next)] : [via.url]));
  }
  for (const [name, finding] of Object.entries(report.vulnerabilities)) {
    assert.ok(leaves(name).size, `Advisory chain has no validated leaf: ${name}`);
    for (const node of finding.nodes) {
      assert.ok(!node.includes('..') && !path.isAbsolute(node), 'Unexpected dependency path');
    }
    for (const via of finding.via) {
      if (typeof via === 'string') {
        assert.ok(report.vulnerabilities[via], `Missing advisory dependency: ${via}`);
        continue;
      }
      if (patched[via.url] !== name) {
        unresolved.add(`${name}: ${via.url}`);
        continue;
      }
      assert.equal(finding.nodes.length, 1, `An unpatched duplicate of ${name} is installed`);
      assert.equal(finding.nodes[0], `node_modules/${name}`);
      seenAdvisories.add(via.url);
    }
  }
  assert.equal(unresolved.size, 0, `Unresolved advisory entries:\n${[...unresolved].join('\n')}`);
  console.log(`Raw npm audit: ${report.metadata.vulnerabilities.total} reported dependency entries; ${seenAdvisories.size} advisories remain in upstream version metadata.`);
  console.log('Every remaining advisory is covered by verified installed patch fingerprints. No other advisory is accepted.');
}

if (require.main === module) {
  verifyInstalled();
  if (!process.argv.includes('--installed-only')) {
    const npmCli = process.env.npm_execpath;
    assert.ok(npmCli, 'Run this gate with npm run security:dependencies');
    const result = spawnSync(process.execPath, [npmCli, 'audit', '--omit=dev', '--json'], {
      cwd: root, encoding: 'utf8', timeout: 120_000, maxBuffer: 10_000_000,
    });
    if (result.error) throw result.error;
    assert.ok([0, 1].includes(result.status), `npm audit failed: ${result.stderr}`);
    verifyAudit(JSON.parse(result.stdout));
  }
  console.log('Mobile installed dependency security verification passed.');
}

module.exports = { assertNoStaleCopies, assertNotInstalled, assertSvgCssNotBundled, verifyAudit, verifyInstalled };
