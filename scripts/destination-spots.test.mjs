import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { destinationSpotName, destinationSpots } from '../frontend_web/src/components/ui/destinationSpots.generated.ts';

test('native and Web use the exact same authored destination silhouettes', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('./generate-destination-spots.mjs', import.meta.url)), '--check']);
  assert.equal(readFileSync(new URL('../frontend_mobile/components/ui/destinationSpots.generated.ts', import.meta.url), 'utf8'),
    readFileSync(new URL('../frontend_web/src/components/ui/destinationSpots.generated.ts', import.meta.url), 'utf8'));
  assert.equal(new Set(Object.values(destinationSpots).map(({ shapes }) => JSON.stringify(shapes))).size,
    Object.keys(destinationSpots).length, 'Each destination has its own visual mark');
});

test('menu, search and native aliases agree without relabelling unrelated actions', () => {
  for (const path of ['chat', '/owner/chat', 'messages', '/dashboard/organization/chat?workspace=internal']) assert.equal(destinationSpotName(path), 'chat');
  for (const path of ['/manager/roster', '/my-roster', '/dashboard/admin/12/manage-pharmacies/roster?pharmacy_id=12']) assert.equal(destinationSpotName(path), 'roster');
  for (const path of ['invoice', '/pharmacist/invoice', '/dashboard/owner/invoices']) assert.equal(destinationSpotName(path), 'invoice');
  for (const path of ['/dashboard/workforce/timesheets', '/workforce-timesheets', '/my-hours']) assert.equal(destinationSpotName(path), 'timesheets');
  assert.equal(destinationSpotName('pharmacies/index'), 'pharmacy');
  for (const path of ['shifts/index', '/owner/shifts', 'shift-centre', '/dashboard/organization/shift-center', '/dashboard/pharmacist/shifts?tab=public']) {
    assert.equal(destinationSpotName(path), 'shift-center');
  }
  assert.equal(destinationSpotName('/owner/post-shift'), 'post-shift');
  for (const path of ['/pay', '/profile/ratings', '/attendance/clock', '/logout', '/search', '/notifications', '/invoice/new']) assert.equal(destinationSpotName(path), null);
});

test('shift discovery keeps the Rx bag and replaces the clock with a lens', () => {
  const search = destinationSpots['find-work'].shapes;
  const shifts = destinationSpots['shift-center'].shapes;
  assert.deepEqual(search.slice(0, 3), shifts.slice(0, 3));
  assert.notDeepEqual(search.slice(3), shifts.slice(3));
  for (const path of ['find-work', 'browse-shifts', 'search-shifts']) assert.equal(destinationSpotName(path), 'find-work');
});
