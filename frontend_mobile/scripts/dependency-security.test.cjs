const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdirSync, mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { assertNoStaleCopies, assertNotInstalled, verifyAudit, verifyInstalled } = require('./verify-dependency-security.cjs');

const root = path.resolve(__dirname, '..');
function isolated(source) {
  const result = spawnSync(process.execPath, ['-e', source], {
    cwd: root, encoding: 'utf8', timeout: 3_000,
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
}

test('installed patches and exact supported leaf versions are present', verifyInstalled);

// SDK 58: expo-router parses link queries with URLSearchParams (query-string and decode-uri-component are gone).
const routerQuery = `
    const assert = require('node:assert/strict');
    const { parseQueryParams } = require('expo-router/build/fork/getStateFromPath-forks.js');
    const parse = query => parseQueryParams('/link?' + query, { name: 'link', params: {} });
`;

test('percent-encoded runs decode promptly without quadratic fallback replacement', () => {
  isolated(`${routerQuery}
    let input = '';
    for (let i = 0; i < 32000; i++) {
      input += '%' + Math.floor(i / 256).toString(16).padStart(2, '0')
        + '%' + (i % 256).toString(16).padStart(2, '0') + 'x';
    }
    input += '%zz';
    assert.ok(parse('q=' + input).q.endsWith('%zz'));
  `);
});

test('percent-encoded links keep valid Unicode and legacy query-string decoding', () => {
  isolated(`${routerQuery}
    for (const text of ['Chemist Tasker', 'Ångström', 'صيدلية', 'a/b?c=d&x=1']) {
      assert.equal(parse('t=' + encodeURIComponent(text)).t, text);
    }
    const parsed = parse('name=Chemist+Tasker&role=%D8%B5%D9%8A%D8%AF%D9%84%D9%8A&bad=%zz&tag=a&tag=b');
    assert.equal(parsed.name, 'Chemist Tasker');
    assert.equal(parsed.role, 'صيدلي');
    assert.equal(parsed.bad, '%zz');
    assert.deepEqual(parsed.tag, ['a', 'b']);
  `);
});

test('patched deepmerge drops __proto__ for every vulnerable merge shape', () => {
  const merge = require('deepmerge');
  const malicious = JSON.parse('{ "__proto__": { "isAdmin": true } }');

  const nullTarget = Object.create(null);
  nullTarget.debug = false;
  const fromNullTarget = merge(nullTarget, malicious);
  assert.equal(Object.getPrototypeOf(fromNullTarget), Object.prototype);
  assert.equal(fromNullTarget.isAdmin, undefined);
  assert.equal(fromNullTarget.debug, false);

  const nested = merge(
    { session: null },
    JSON.parse('{ "session": { "__proto__": { "isAdmin": true } } }'),
  );
  assert.equal(Object.getPrototypeOf(nested.session), Object.prototype);
  assert.equal(nested.session.isAdmin, undefined);

  const poisonedTarget = JSON.parse('{ "__proto__": { "isAdmin": true }, "debug": false }');
  const fromTarget = merge(poisonedTarget, { verbose: true });
  assert.equal(Object.getPrototypeOf(fromTarget), Object.prototype);
  assert.equal(fromTarget.isAdmin, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(fromTarget, '__proto__'), false);
  assert.equal(fromTarget.debug, false);
  assert.equal(fromTarget.verbose, true);

  const arrayClone = merge(
    { list: [] },
    JSON.parse('{ "list": [ { "__proto__": { "isAdmin": true }, "value": 7 } ] }'),
  );
  assert.equal(Object.getPrototypeOf(arrayClone.list[0]), Object.prototype);
  assert.equal(arrayClone.list[0].isAdmin, undefined);
  assert.equal(arrayClone.list[0].value, 7);
  assert.equal({}.isAdmin, undefined);
});

test('deep brace/parenthesis patterns and direct ASTs stop before recursive overflow', () => {
  isolated(`
    const assert = require('node:assert/strict'), braces = require('braces');
    for (const [left,right] of [['{','}'], ['(',')'], ['({','})']]) {
      const input = left.repeat(4500) + 'a,b' + right.repeat(4500);
      for (const method of ['parse','compile','expand','stringify']) {
        assert.throws(() => braces[method](input), SyntaxError);
      }
    }
    let ast = { type: 'text', value: 'a' };
    for (let i=0;i<4500;i++) ast={type:'root',nodes:[ast]};
    for (const method of ['compile','expand','stringify']) assert.throws(() => braces[method](ast), SyntaxError);
    let iterable = { type:'text', value:'a' }, indexed = { type:'text', value:'a' };
    for(let i=0;i<10000;i++) {
      iterable = {type:'root',nodes:new Set([iterable])};
      indexed = {type:'root',nodes:{0:indexed,length:1}};
    }
    for(const method of ['compile','stringify']) assert.throws(() => braces[method](iterable), SyntaxError);
    assert.throws(() => braces.expand(indexed), SyntaxError);
    const cycle={type:'root',nodes:[]}; cycle.nodes.push(cycle);
    for (const method of ['compile','expand','stringify']) assert.throws(() => braces[method](cycle), SyntaxError);
    let array=['a'];for(let i=0;i<4500;i++) array=[array];
    assert.throws(() => require('braces/lib/utils').flatten(array), SyntaxError);
    assert.throws(() => braces.expand({type:'root',nodes:[{type:'text',value:'start'}, {type:'text',value:array}]}), SyntaxError);
    assert.deepEqual(braces.expand('src/{app,roles}/{a,b}.{ts,tsx}'),
      ['src/app/a.ts','src/app/a.tsx','src/app/b.ts','src/app/b.tsx',
       'src/roles/a.ts','src/roles/a.tsx','src/roles/b.ts','src/roles/b.tsx']);
    assert.deepEqual(require('micromatch')(['src/a.ts','src/b.tsx','doc.md'],'src/*.{ts,tsx}'), ['src/a.ts','src/b.tsx']);
    assert.deepEqual(require('braces/lib/utils').flatten([1,[2,[3]],undefined]), [1,2,3]);
  `);
});

test('RSA verifier rejects nested padding and preserves valid SHA signatures', () => {
  const forge = require('node-forge');
  const keys = forge.pki.rsa.generateKeyPair({ bits: 1024, e: 3 });
  const digest = forge.md.sha256.create().update('candidate profile');
  const valid = keys.privateKey.sign(digest);
  assert.equal(keys.publicKey.verify(digest.digest().getBytes(), valid), true);
  const a = forge.asn1;
  const node = (type, constructed, value) => a.create(a.Class.UNIVERSAL, type, constructed, value);
  // Use raw private exponentiation: the encoded block already contains padding.
  function rawSignature(parameters, extra) {
    const algorithm = node(a.Type.SEQUENCE, true,
      [node(a.Type.OID, false, a.oidToDer(forge.pki.oids.sha256).getBytes()), ...parameters, ...extra]);
    const info = node(a.Type.SEQUENCE, true, [algorithm, node(a.Type.OCTETSTRING, false, digest.digest().getBytes())]);
    const bytes = a.toDer(info).getBytes();
    const size = Math.ceil(keys.privateKey.n.bitLength()/8);
    return forge.pki.rsa.encrypt('\x00\x01'+'\xff'.repeat(size-bytes.length-3)+'\x00'+bytes, keys.privateKey, false);
  }
  for (const parameters of [[], [node(a.Type.NULL, false, '')]]) {
    assert.equal(keys.publicKey.verify(digest.digest().getBytes(), rawSignature(parameters, [])), true);
    assert.throws(() => keys.publicKey.verify(digest.digest().getBytes(),
      rawSignature(parameters, [node(a.Type.OCTETSTRING, false, 'extra')])), /DigestInfo/);
  }
  assert.throws(() => keys.publicKey.verify(digest.digest().getBytes(),
    rawSignature([node(a.Type.NULL, false, 'garbage')], [])), /DigestInfo/);
  const expoCertificates = require('@expo/code-signing-certificates');
  const certificate = expoCertificates.generateSelfSignedCodeSigningCertificate({
    keyPair: keys, commonName: 'Artificial security compatibility test',
    validityNotBefore: new Date(Date.now() - 60_000), validityNotAfter: new Date(Date.now() + 60_000),
  });
  assert.doesNotThrow(() => expoCertificates.validateSelfSignedCertificate(certificate, keys));
  assert.ok(expoCertificates.signBufferRSASHA256AndVerify(keys.privateKey, certificate, Buffer.from('valid update')));
});

test('patched deepmerge rejects returned-object prototype poisoning and preserves normal merges', () => {
  const merge = require('deepmerge');
  const values = [
    merge(Object.create(null), JSON.parse('{"__proto__":{"isAdmin":true}}')),
    merge({ session: null }, JSON.parse('{"session":{"__proto__":{"isAdmin":true}}}')).session,
    merge(JSON.parse('{"__proto__":{"isAdmin":true},"debug":false}'), {}),
    merge({ list: [] }, JSON.parse('{"list":[{"__proto__":{"isAdmin":true}}]}')).list[0],
  ];
  for (const value of values) {
    assert.equal(Object.getPrototypeOf(value), Object.prototype);
    assert.equal(value.isAdmin, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(value, '__proto__'), false);
  }
  assert.equal(({}).isAdmin, undefined);
  assert.deepEqual(
    merge({ a: { x: 1 }, list: [1] }, { a: { y: 2 }, list: [2] }),
    { a: { x: 1, y: 2 }, list: [1, 2] },
  );
});

for (const metro of ['metro', '@expo/metro']) test(`${metro} image parsers reject zero-size entries and keep valid dimensions`, () => {
  isolated(`
    const assert=require('node:assert/strict');
    const assets=require('node:module').createRequire(require.resolve('${metro}/package.json'))('metro/private/Assets');
    const icns=Buffer.alloc(16);icns.write('icns');icns.writeUInt32BE(16,4);icns.write('ic07',8);
    const jxl=Buffer.from('0000000c4a584c200d0a870a000000006a786c7000000000','hex');
    for (const bytes of [icns, jxl, Buffer.alloc(0)]) {
      assert.throws(()=>assets.getAssetSize('png',bytes,'invalid.png'));
    }
    const png=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489','hex');
    assert.deepEqual(assets.getAssetSize('png',png,'valid.png'),{width:1,height:1});
    assert.throws(()=>assets.getAssetSize('png',png.subarray(0,16),'truncated.png'));
    const zero=Buffer.from(png);zero.writeUInt32BE(0,16);
    assert.throws(()=>assets.getAssetSize('png',zero,'zero.png'));
  `);
});

for (const metro of ['metro', '@expo/metro']) test(`${metro} reads filesystem images as bytes for dimension parsing`, () => {
  isolated(`
    const assert = require('node:assert/strict');
    const path = require('node:path');
    const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
    const dir = mkdtempSync(path.join(require('node:os').tmpdir(), 'ct-metro-image-'));
    const asset = path.join(dir, 'pixel.png');
    writeFileSync(asset, Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex'));
    (async () => {
      try {
        const assets = require('node:module').createRequire(require.resolve('${metro}/package.json'))('metro/private/Assets');
        const data = await assets.getAssetData(asset, 'pixel.png', [], 'web', '/assets');
        assert.equal(data.width, 1);
        assert.equal(data.height, 1);
        assert.equal(data.type, 'png');
      } finally { rmSync(dir, { recursive: true, force: true }); }
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `);
});

test('Podfile.lock YAML loading and Firestore Node client retain their public APIs', async () => {
  // SDK 56: @expo/xcpretty replaced @istanbuljs/load-nyc-config as the pinned js-yaml 4.3.2 consumer.
  const { loadPodfileLock } = require('@expo/xcpretty/build/utils/parsePodfileLock');
  const lock = loadPodfileLock('PODS:\n  - React-Core (0.85.3)\nCOCOAPODS: 1.16.2\n');
  assert.deepEqual(lock.PODS, ['React-Core (0.85.3)']);
  assert.equal(lock.COCOAPODS, '1.16.2');
  assert.throws(() => loadPodfileLock('x: !!js/function "function () {}"\n'), /unknown tag/);
  const app = require('firebase/app').initializeApp({ projectId: 'security-compatibility-test' }, 'security-compatibility-test');
  const firestore = require('firebase/firestore');
  assert.ok(firestore.getFirestore(app));
  await firestore.terminate(firestore.getFirestore(app));
  await require('firebase/app').deleteApp(app);
});

test('security gate rejects new advisories and unpatched duplicate dependency copies', () => {
  const report = { auditReportVersion: 2, metadata: { vulnerabilities: { total: 1 } }, vulnerabilities: {
    braces: { nodes: ['node_modules/braces'], via: [{ url: 'https://github.com/advisories/GHSA-vfj7-8cjw-p6xm' }] },
  } };
  verifyAudit(report);
  report.vulnerabilities.braces.nodes.push('node_modules/other/node_modules/braces');
  assert.throws(() => verifyAudit(report), /unpatched duplicate/);
  report.vulnerabilities.braces.nodes.pop();
  report.vulnerabilities.braces.via[0].url = 'https://github.com/advisories/NEW';
  assert.throws(() => verifyAudit(report), /Unresolved advisory/);
});

test('legacy minimatch 3.1.5 has no globParts amplification and only its root copy is accepted', () => {
  const { readFileSync } = require('node:fs');
  const source = readFileSync(require.resolve('minimatch'), 'utf8');
  assert.doesNotMatch(source, /firstPhasePreProcess|optimizationLevel/);
  const minimatch = require('minimatch');
  const pattern = Array(64).fill('**/..').join('/') + '/x';
  assert.equal(new minimatch.Minimatch(pattern).set.length, 1);
  assert.equal(minimatch('a/b/x', '**/x'), true);
  const report = { auditReportVersion: 2, metadata: { vulnerabilities: { total: 1 } }, vulnerabilities: {
    minimatch: { nodes: ['node_modules/minimatch'], via: [{ url: 'https://github.com/advisories/GHSA-g3hv-75wg-m249' }] },
  } };
  verifyAudit(report);
  report.vulnerabilities.minimatch.nodes.push('node_modules/glob/node_modules/minimatch');
  assert.throws(() => verifyAudit(report), /unpatched duplicate/);
});

test('security gate reports every new advisory and only accepts the fingerprinted deepmerge location', () => {
  const report = { auditReportVersion: 2, metadata: { vulnerabilities: { total: 1 } }, vulnerabilities: {
    deepmerge: { nodes: ['node_modules/deepmerge'], via: [{ url: 'https://github.com/advisories/GHSA-gcqx-w48m-w2h4' }] },
  } };
  verifyAudit(report);
  report.vulnerabilities.deepmerge.nodes.push('node_modules/other/node_modules/deepmerge');
  assert.throws(() => verifyAudit(report), /unpatched duplicate/);
  report.vulnerabilities.deepmerge.nodes.pop();
  report.vulnerabilities.deepmerge.via.push({ url: 'https://github.com/advisories/NEW-DEEPMERGE' });
  report.vulnerabilities.qs = {
    nodes: ['node_modules/qs'], via: [{ url: 'https://github.com/advisories/GHSA-6pq8-jhm2-2vcw' }],
  };
  assert.throws(() => verifyAudit(report), error => {
    assert.match(error.message, /NEW-DEEPMERGE/);
    assert.match(error.message, /GHSA-6pq8-jhm2-2vcw/);
    return true;
  });
});

test('a stale removed package left in node_modules fails even with a clean lockfile', () => {
  const folder = mkdtempSync(path.join(process.env.SECURITY_TEST_TMP || tmpdir(), 'mobile-security-stale-'));
  const plant = (...parts) => {
    mkdirSync(path.join(folder, ...parts), { recursive: true });
    writeFileSync(path.join(folder, ...parts, 'package.json'), '{"name":"fixture","version":"1.0.0"}');
  };
  try {
    plant();
    plant('node_modules', '@scope', 'tool');
    plant('node_modules', 'ajv');
    assertNotInstalled(['fast-uri', 'undici', 'image-size', 'sprintf-js'], folder);
    plant('node_modules', '@scope', 'tool', 'node_modules', 'undici');
    assert.throws(() => assertNotInstalled(['undici'], folder), /Removed packages are installed/);
    plant('node_modules', 'fast-uri');
    assert.throws(() => assertNotInstalled(['fast-uri'], folder), /fast-uri is installed/);
  } finally {
    assert.equal(path.dirname(folder), path.resolve(process.env.SECURITY_TEST_TMP || tmpdir()));
    rmSync(folder, { recursive: true, force: true });
  }
});

test('stale minimatch and nested deepmerge copies fail while allowed root copies stay installed', () => {
  const folder = mkdtempSync(path.join(process.env.SECURITY_TEST_TMP || tmpdir(), 'mobile-security-cli-'));
  const plant = (...parts) => {
    mkdirSync(path.join(folder, ...parts), { recursive: true });
    writeFileSync(path.join(folder, ...parts, 'package.json'), '{"name":"fixture","version":"1.0.0"}');
  };
  try {
    plant();
    for (const parent of [[], ['@expo', 'fingerprint'], ['glob'], ['@expo', 'cli']]) {
      plant('node_modules', ...parent, ...(parent.length ? ['node_modules'] : []), 'minimatch');
    }
    assert.throws(() => assertNoStaleCopies(folder), /Stale nested copies[\s\S]*@expo[\\/]cli[\\/]node_modules[\\/]minimatch/);
    const cliMatcher = path.join(folder, 'node_modules', '@expo', 'cli', 'node_modules', 'minimatch', 'package.json');
    writeFileSync(cliMatcher, '{"name":"minimatch","version":"11.0.1"}');
    assert.throws(() => assertNoStaleCopies(folder), /Stale nested copies/);
    writeFileSync(cliMatcher, '{"name":"minimatch","version":"11.0.10"}');
    assertNoStaleCopies(folder);
    rmSync(path.join(folder, 'node_modules', '@expo', 'cli'), { recursive: true });
    assertNoStaleCopies(folder);
    // The deepmerge override hoists one patched root copy; an old nested 2.2.1/3.3.0 copy would ship unpatched.
    plant('node_modules', 'deepmerge');
    assertNoStaleCopies(folder);
    for (const consumer of [['formik'], ['@callstack', 'react-theme-provider'], ['@scope', 'other']]) {
      plant('node_modules', ...consumer, 'node_modules', 'deepmerge');
      assert.throws(() => assertNoStaleCopies(folder), /Stale nested copies[\s\S]*node_modules[\\/]deepmerge/);
      rmSync(path.join(folder, 'node_modules', ...consumer), { recursive: true });
    }
    assertNoStaleCopies(folder);
  } finally {
    assert.equal(path.dirname(folder), path.resolve(process.env.SECURITY_TEST_TMP || tmpdir()));
    rmSync(folder, { recursive: true, force: true });
  }
});

test('no fast-uri copy can normalize percent-encoded dangerous URI schemes', () => {
  // SDK 55 removed fast-uri; if a copy returns, this falls back to the 3.1.9 behaviour check.
  let uri;
  try { uri = require('fast-uri'); } catch { return assert.throws(() => require.resolve('fast-uri/package.json')); }
  for (const value of ['%6Aavascript:alert(1)', '%u006Aavascript:alert(1)']) {
    let normalized;
    try { normalized = uri.normalize(value); }
    catch { continue; } // Rejecting malformed URI schemes is also safe.
    assert.notEqual(normalized, 'javascript:alert(1)');
  }
});

for (const entry of ['deepmerge', 'deepmerge/dist/umd.js']) {
  test(`${entry} cannot change a returned object's prototype through source or target keys`, async t => {
    const merge = require(entry);
    const payload = () => JSON.parse('{"__proto__":{"mobilePrototypeInjected":true},"safe":"kept"}');
    const cases = [
      ['null-prototype target', () => merge(Object.create(null), payload())],
      ['own prototype key on target', () => merge(payload(), { extra: true })],
      ['own prototype keys on both sides', () => merge(payload(), payload())],
      ['cloned array element', () => merge({ rows: [] }, { rows: [payload()] }).rows[0]],
      ...[null, undefined, false, 0, 'placeholder'].map(value => [
        `nested ${String(value)} placeholder`,
        () => merge({ session: value }, { session: payload() }).session,
      ]),
    ];
    for (const [name, run] of cases) {
      await t.test(name, () => {
        const result = run();
        assert.equal(Object.getPrototypeOf(result), Object.prototype);
        assert.equal(result.mobilePrototypeInjected, undefined);
        assert.equal(Object.hasOwn(result, '__proto__'), false);
        assert.equal(result.safe, 'kept');
        assert.equal({}.mobilePrototypeInjected, undefined);
      });
    }

    await t.test('ordinary nested data, symbols, arrays and custom merges remain compatible', () => {
      const symbol = Symbol('config');
      const target = { nested: { one: 1 }, rows: [1], [symbol]: { left: true } };
      const source = { nested: { two: 2 }, rows: [2], [symbol]: { right: true } };
      assert.deepEqual(merge(target, source), {
        nested: { one: 1, two: 2 }, rows: [1, 2], [symbol]: { left: true, right: true },
      });
      assert.deepEqual(target.rows, [1]);
      assert.deepEqual(source.rows, [2]);
      assert.deepEqual(merge({ rows: [1] }, { rows: [2] }, {
        arrayMerge: (_target, values) => values,
      }).rows, [2]);
      assert.deepEqual(merge({ nested: { one: 1 } }, { nested: { two: 2 } }, {
        customMerge: key => key === 'nested' ? (left, right) => [left, right] : undefined,
      }).nested, [{ one: 1 }, { two: 2 }]);
      assert.deepEqual(merge.all([{ one: 1 }, { two: 2 }]), { one: 1, two: 2 });
      assert.deepEqual(merge(JSON.parse('{"constructor":{"name":"data"},"prototype":{"label":"data"}}'), {}),
        JSON.parse('{"constructor":{"name":"data"},"prototype":{"label":"data"}}'));
    });
  });
}

test('deepmerge override keeps Formik values, validation errors and Paper themes compatible', () => {
  isolated(`
    const assert = require('node:assert/strict');
    const React = require('react');
    const { renderToString } = require('react-dom/server');
    const { Formik, setIn, prepareDataForValidation } = require('formik');
    const { createTheming } = require('@callstack/react-theme-provider');
    // Frozen expectations also checked against the former deepmerge 2.2.1/3.3.0 consumers.
    const initialValues = { profile: { name: 'Ada' }, shifts: [{ start: '', end: '17:00' }], tags: ['a', ''] };
    const values = setIn(initialValues, 'shifts[0].start', '09:00');
    assert.deepEqual(values, { profile: { name: 'Ada' }, shifts: [{ start: '09:00', end: '17:00' }], tags: ['a', ''] });
    assert.equal(initialValues.shifts[0].start, '');
    assert.deepEqual(prepareDataForValidation(values), {
      profile: { name: 'Ada' }, shifts: [{ start: '09:00', end: '17:00' }], tags: ['a', undefined],
    });
    let form;
    const schema = { validate: (normalized, options) => {
      assert.deepEqual(normalized, prepareDataForValidation(values));
      assert.equal(options.abortEarly, false);
      return Promise.reject({ name: 'ValidationError', inner: [
        { path: 'shifts[0].end', message: 'schema' },
        { path: 'profile.name', message: 'schema' },
      ] });
    } };
    renderToString(React.createElement(Formik, {
      initialValues: values, onSubmit: () => {}, validationSchema: schema,
      validate: input => {
        assert.deepEqual(input, values);
        return { shifts: [{ rate: 'form' }, { start: 'second' }], profile: { name: 'form' } };
      },
    }, bag => { form = bag; return null; }));
    assert.deepEqual(form.values, values);
    form.registerField('shifts[0].start', { validate: value => {
      assert.equal(value, '09:00');
      return 'field';
    } });
    // validateForm reaches Formik's real runAllValidations deepmerge.all + private arrayMerge.
    form.validateForm().then(errors => {
      assert.deepEqual(errors, {
        shifts: [{ start: 'field', end: 'schema', rate: 'form' }, { start: 'second' }],
        profile: { name: 'form' },
      });
      assert.deepEqual(form.values, values);
    }).catch(error => { console.error(error); process.exitCode = 1; });

    const { ThemeProvider, useTheme, withTheme } = createTheming({});
    const base = { dark: false, colors: { primary: '#1', bg: '#2' }, fonts: { regular: { family: 'I', weight: '400' } }, list: [1, 2] };
    const overrides = { colors: { primary: '#9' }, fonts: { regular: { weight: '500' } }, list: [3] };
    const before = JSON.stringify([base, overrides]);
    const expected = { dark: false, colors: { primary: '#9', bg: '#2' }, fonts: { regular: { family: 'I', weight: '500' } }, list: [1, 2, 3] };
    const HookProbe = () => { assert.deepEqual(useTheme(overrides), expected); return null; };
    const WrappedProbe = withTheme(({ theme }) => { assert.deepEqual(theme, expected); return null; });
    renderToString(React.createElement(ThemeProvider, { theme: base },
      React.createElement(HookProbe), React.createElement(WrappedProbe, { theme: overrides })));
    assert.equal(JSON.stringify([base, overrides]), before);
  `);
});

test('Expo config modifications preserve valid plugin merging without inherited injected flags', async () => {
  const { readFileSync } = require('node:fs');
  const folder = mkdtempSync(path.join(tmpdir(), 'ct-expo-config-security-'));
  const configPath = path.join(folder, 'app.json');
  const initial = JSON.stringify({ expo: {
    name: 'Security fixture', slug: 'security-fixture', extra: { session: null },
    plugins: [['fixture-plugin', { settings: { one: 1 }, rows: [1] }]],
  } });
  try {
    writeFileSync(path.join(folder, 'package.json'), '{"name":"security-fixture","version":"1.0.0"}');
    writeFileSync(configPath, initial);
    // SDK 56 nests @expo/config (no root copy); expo's own copy is the one app config loading runs.
    const expoConfig = require('node:module').createRequire(require.resolve('expo/package.json'))('@expo/config');
    const result = await expoConfig.modifyConfigAsync(folder, {
      extra: { session: JSON.parse('{"__proto__":{"mobilePrototypeInjected":true},"safe":"kept"}') },
      plugins: [['fixture-plugin', { settings: { two: 2 }, rows: [2] }]],
    }, { skipSDKVersionRequirement: true, skipPlugins: true }, { dryRun: true });
    assert.equal(result.type, 'success');
    assert.equal(result.config.name, 'Security fixture');
    assert.equal(Object.getPrototypeOf(result.config.extra.session), Object.prototype);
    assert.equal(result.config.extra.session.mobilePrototypeInjected, undefined);
    assert.equal(result.config.extra.session.safe, 'kept');
    assert.deepEqual(result.config.plugins, [['fixture-plugin', { settings: { one: 1, two: 2 }, rows: [1, 2] }]]);
    assert.equal(readFileSync(configPath, 'utf8'), initial);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test('qs comma serialization handles hostile toString data and retains Places query encoding', () => {
  const qs = require('qs');
  for (const value of [
    qs.parse('a[0][toString]=x', { allowPrototypes: true }),
    qs.parse('a[][b]=c', { plainObjects: true }),
    JSON.parse('{"a":[{"toString":"x"}]}'),
  ]) {
    for (const encodeValuesOnly of [false, true]) {
      assert.doesNotThrow(() => qs.stringify(value, { arrayFormat: 'comma', encodeValuesOnly }));
    }
  }
  assert.equal(qs.stringify({ a: ['one', 'two'] }, { arrayFormat: 'comma' }), 'a=one%2Ctwo');
  const query = { input: 'Gold Coast & Tweed', key: 'fixture-key', components: 'country:au', language: 'en' };
  const encoded = qs.stringify(query);
  assert.equal(encoded, 'input=Gold%20Coast%20%26%20Tweed&key=fixture-key&components=country%3Aau&language=en');
  assert.deepEqual(qs.parse(encoded), query);
});

test('upgraded security dependencies preserve supported APIs and reject invalid OIDs', () => {
  const forge = require('node-forge');
  assert.equal(require('node-forge/package.json').version, '1.4.4');
  assert.throws(() => forge.asn1.oidToDer('0.42.840.113549.1.1.1'), /invalid oid|out of range/i);
  const { createRequire } = require('node:module');
  const { globSync, globStream } = createRequire(require.resolve('@expo/cli/package.json'))('glob');
  assert.equal(typeof globSync, 'function');
  assert.equal(typeof globStream, 'function');
  // @expo/cli 55 no longer depends on minimatch (it uses picomatch).
  assert.equal('minimatch' in require('@expo/cli/package.json').dependencies, false);
  const fingerprintRequire = createRequire(path.join(root, 'node_modules/@expo/fingerprint/package.json'));
  for (const dependent of [fingerprintRequire]) {
    const matcher = dependent('minimatch');
    assert.equal(typeof matcher.minimatch, 'function');
    assert.equal(matcher.minimatch('app/screens/index.tsx', 'app/**/*.tsx'), true);
    assert.equal(matcher.minimatch('app/screens/index.js', 'app/**/*.tsx'), false);
  }
  assert.equal(require('follow-redirects/package.json').version, '1.16.2');
});

test('Expo glob rejects amplified pattern and ignore inputs through the patched public API', () => {
  isolated(`
    const assert = require('node:assert/strict');
    const { createRequire } = require('node:module');
    const payload = Array.from({ length: 14 }, (_, i) => '**/../x' + i + '/y' + i).join('/');
    for (const consumer of ['@expo/cli', '@expo/fingerprint']) {
      const fromConsumer = createRequire(require.resolve(consumer + '/package.json'));
      assert.equal(fromConsumer('glob/package.json').version, '14.0.6');
      const { globSync } = fromConsumer('glob');
      for (const ignore of [payload, [payload]]) {
        assert.throws(() => globSync('*', { ignore, platform: 'posix' }), /too many patterns|brace expansion.*limit|pattern.*limit/i);
      }
      assert.throws(() => globSync(payload, { platform: 'posix' }), /too many patterns|brace expansion.*limit|pattern.*limit/i);
    }
  `);
});

test('Expo glob preserves ordinary matches and literal braces in an absolute ignore root', () => {
  const { createRequire } = require('node:module');
  const directory = mkdtempSync(path.join(tmpdir(), 'ct-glob-ignore-'));
  try {
    const cwd = path.join(directory, 'root{7,8}');
    mkdirSync(cwd);
    writeFileSync(path.join(cwd, 'keep.txt'), 'fixture');
    writeFileSync(path.join(cwd, 'skip.log'), 'fixture');
    for (const consumer of ['@expo/cli', '@expo/fingerprint']) {
      const { globSync } = createRequire(require.resolve(consumer + '/package.json'))('glob');
      assert.deepEqual(globSync('*.txt', { cwd, platform: 'posix' }), ['keep.txt']);
      assert.deepEqual(globSync('*', { cwd, root: cwd, ignore: ['/skip.log'], platform: 'posix' }), ['keep.txt']);
      assert.deepEqual(globSync('*', { cwd, ignore: ['*.log'], platform: 'posix' }), ['keep.txt']);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('shipped Windows spawn parser rejects line separators and protects batch arguments', () => {
  const vm = require('node:vm');
  const { readFileSync } = require('node:fs');
  const filename = require.resolve('cross-spawn/lib/parse');
  const parserModule = { exports: {} };
  const resolvedGradle = String.raw`C:\fixture\gradle\bin\gradle.bat`;
  // Linux executes the shipped parser and escape modules with a Windows path
  // resolver fixture. No shell is launched and this is not a Windows OS proof.
  vm.runInNewContext(readFileSync(filename, 'utf8'), {
    module: parserModule, exports: parserModule.exports,
    process: { platform: 'win32', env: {} },
    require(name) {
      if (name === 'path') return path.win32;
      if (name === './util/resolveCommand') return parsed => parsed.command === 'gradle' ? resolvedGradle : parsed.command;
      if (name === './util/readShebang') return () => null;
      return require(path.resolve(path.dirname(filename), name));
    },
  }, { filename });
  const parse = parserModule.exports;
  for (const command of [String.raw`C:\fixture\tool.cmd`, String.raw`C:\fixture\tool.bat. `, '"tool.cmd"']) {
    for (const separator of ['\r', '\n', '\r\n']) {
      assert.throws(() => parse(command, ['first' + separator + 'second']),
        error => error.name === 'TypeError' && /line breaks/.test(error.message));
    }
    const result = parse(command, ['" & CT_MARKER & "', '%CT_DEPENDENCY_TEST%', '!CT_DEPENDENCY_TEST!']);
    assert.equal(result.command, 'cmd.exe');
    assert.deepEqual(Array.from(result.args.slice(0, -1)), ['/d', '/e:on', '/v:off', '/s', '/c']);
    assert.equal(result.options.windowsVerbatimArguments, true);
    const shellText = result.args[result.args.length - 1];
    assert.ok(shellText.includes('""" & CT_MARKER & """'));
    assert.ok(shellText.includes('"%%cd:~,%CT_DEPENDENCY_TEST%%cd:~,%"'));
  }
  const gradle = parse('gradle', ['--version']);
  assert.ok(gradle.args.at(-1).includes('"' + resolvedGradle + '"'));
  const executableArgs = ['ordinary space', 'a"b', 'x & y'];
  const executable = parse(String.raw`C:\fixture\tool.exe`, executableArgs);
  assert.equal(executable.command, String.raw`C:\fixture\tool.exe`);
  assert.deepEqual(executable.args, executableArgs);
  assert.equal(executable.options.windowsVerbatimArguments, undefined);
});

test('patched spawn and the real Expo consumer preserve arguments, output and exit status', async () => {
  const spawn = require('cross-spawn');
  const spawnAsync = require('@expo/spawn-async');
  const args = ['ordinary space', 'a"b', 'x & y', '%CT_DEPENDENCY_TEST%', '!CT_DEPENDENCY_TEST!'];
  const script = 'process.stdout.write(JSON.stringify(process.argv.slice(1)))';
  const result = spawn.sync(process.execPath, ['-e', script, ...args], { encoding: 'utf8', timeout: 3000 });
  assert.equal(result.error, null);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), args);
  const expoResult = await spawnAsync(process.execPath, ['-e', script, ...args]);
  assert.equal(expoResult.status, 0);
  assert.deepEqual(JSON.parse(expoResult.stdout), args);
  await assert.rejects(spawnAsync(process.execPath, ['-e', 'process.stderr.write("fixture failure"); process.exit(23)']),
    error => error.status === 23 && error.stderr === 'fixture failure');
});
