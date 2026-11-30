const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, imports = {}) {
  const result = {};
  const source = fs.readFileSync(path.resolve(__dirname, file), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(code, { exports: result, URL, URLSearchParams, require(name) {
    assert.ok(Object.hasOwn(imports, name), `Unmocked module ${name}`); return imports[name];
  } });
  return result;
}
const nav = load('../utils/notificationNavigation.ts', {
  '@/roles/shared/shifts/shiftSurface': load('../roles/shared/shifts/shiftSurface.ts'),
  '@/features/explore/publicHubRoutes': load('../features/explore/publicHubRoutes.ts'),
});
const input = (actionUrl, extra = {}) => ({ actionUrl, payload: { kind: 'roster_cover_invited', ...extra } });

test('team-cover notifications keep an explicit pharmacy destination and do not fall through to generic shifts', () => {
  for (const kind of ['roster_cover_invited', 'roster_cover_responded']) {
    const notice = input('/dashboard/team-cover?pharmacy_id=27', { kind });
    assert.equal(nav.resolveShiftNotificationRoute({ ...notice, userRole: 'PHARMACIST' }), null);
    assert.equal(nav.resolveWorkforceNotificationRoute(notice), '/team-cover?pharmacy_id=27');
  }
  assert.equal(nav.resolveWorkforceNotificationRoute(input('https://chemisttasker.com.au/dashboard/team-cover?pharmacy_id=27')), '/team-cover?pharmacy_id=27');
});

test('team-cover notifications refuse hostile hosts, duplicate scope, redirects and mismatched payloads', () => {
  for (const url of [
    'https://evil.example/dashboard/team-cover?pharmacy_id=27', '//evil.example/dashboard/team-cover?pharmacy_id=27',
    '/dashboard/team-cover?pharmacy_id=27&pharmacy_id=28', '/dashboard/team-cover?pharmacy_id=27&next=/admin',
    '/dashboard/team-cover?pharmacy_id=0', '/dashboard/team-cover?pharmacy_id=2.7', '/dashboard/team-cover?pharmacy_id=1e2',
    '/dashboard/team-cover?pharmacy_id=27#anything', ' /dashboard/team-cover?pharmacy_id=27',
    '/dashboard/owner/manage-pharmacies/roster?pharmacy=27', 'https://user@chemisttasker.com.au/dashboard/team-cover?pharmacy_id=27',
  ]) assert.equal(nav.resolveWorkforceNotificationRoute(input(url)), null, url);
  assert.equal(nav.resolveWorkforceNotificationRoute(input('/dashboard/team-cover?pharmacy_id=27', { pharmacy_id: 28 })), null);
  assert.equal(nav.resolveWorkforceNotificationRoute({ payload: { kind: 'unrelated' } }), undefined);
});
