const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

// Tab screens stay mounted, so a Home that loads once keeps stale bookings and rosters until pull-to-refresh.
test('every role Home re-reads its data when it regains focus', () => {
  for (const file of ['roles/shared/dashboard/WorkerHome.tsx', 'roles/owner/dashboard.tsx',
    'roles/organization/dashboard.tsx', 'app/admin/index.tsx', 'roles/explorer/dashboard.tsx']) {
    const source = readFileSync(join(__dirname, '..', file), 'utf8');
    assert.match(source, /useFocusEffect\(useCallback\(\(\) => \{[\s\S]*?void load\(\);[\s\S]*?\}, \[load\]\)\);/, file);
    assert.doesNotMatch(source, /\buseEffect\(/, `${file} must not load once on mount`);
  }
});
