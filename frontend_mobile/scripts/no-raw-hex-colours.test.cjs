// Screens take colours from constants/tokens so dark mode reaches them. A raw hex literal in roles/ or features/
// .tsx is allowed only where it is listed here: fixed colours that read the same in both modes (shadows, brand
// gradients, saturated fills under white labels, the camera frame, map overlays, video letterboxing).
// themed('#legacy', colors.x) keeps a legacy light value exactly and is not counted.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const allowed = new Map([
  ['features/parity/attendance.tsx', 4],
  ['roles/organization/invite.tsx', 3],
  ['roles/owner/OwnerNextAction.tsx', 14],
  ['roles/owner/profile-detail.tsx', 8],
  ['roles/pharmacist/invoice.tsx', 2],
  ['roles/pharmacist/invoice/[id].tsx', 5],
  ['roles/pharmacist/invoice/new.tsx', 2],
  ['roles/shared/availability/AvailabilityRadiusMap.native.tsx', 1],
  ['roles/shared/availability/SetAvailabilityScreen.tsx', 8],
  ['roles/shared/calendar/index.tsx', 7],
  ['roles/shared/chat/ChatListItem.tsx', 1],
  ['roles/shared/hub/HubFeed.tsx', 6],
  ['roles/shared/hub/HubScreen.tsx', 5],
  ['roles/shared/hub/PostCard.tsx', 3],
  ['roles/shared/messages/[id].tsx', 2],
  ['roles/shared/pharmacies/GooglePlacesInput.tsx', 1],
  ['roles/shared/pharmacies/PharmacyForm.tsx', 4],
  ['roles/shared/pills/PillsScreen.tsx', 7],
  ['roles/shared/shifts/ActiveShiftsPage/ActiveShiftCards.tsx', 3],
  ['roles/shared/shifts/ActiveShiftsPage/components/Candidates/PublicLevelView.tsx', 1],
  ['roles/shared/shifts/ActiveShiftsPage/components/Candidates/SlotSelector.tsx', 1],
  ['roles/shared/shifts/ActiveShiftsPage/components/Candidates/StatusCard.tsx', 2],
  ['roles/shared/shifts/ActiveShiftsPage/components/Escalation/EscalationStepper.tsx', 2],
  ['roles/shared/skills/VerificationBadges.tsx', 4],
  ['roles/shared/talent-board/components/AvailabilitySidebar.tsx', 2],
  ['roles/shared/talent-board/components/PitchDialog.tsx', 3],
  ['roles/shared/talent-board/components/TalentCardV2.tsx', 7],
  ['roles/shared/talent-board/index.tsx', 2],
]);

function* tsxFiles(dir) {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) yield* tsxFiles(rel);
    else if (entry.name.endsWith('.tsx')) yield rel;
  }
}

const rawHex = (source) => [...source.matchAll(/(['"])#[0-9A-Fa-f]{3,8}\1/g)]
  .filter((match) => !source.slice(0, match.index).endsWith('themed(')).length;

test('no new raw hex colours in roles/ and features/ screens', () => {
  const over = [];
  for (const file of [...tsxFiles('roles'), ...tsxFiles('features')]) {
    const count = rawHex(fs.readFileSync(path.join(root, file), 'utf8'));
    if (count > (allowed.get(file) ?? 0)) over.push(`${file}: ${count} raw hex (allowed ${allowed.get(file) ?? 0})`);
  }
  assert.deepEqual(over, [], 'use a colour token from @/constants/tokens instead');
});

test('the guard counts raw hex but not themed legacy values', () => {
  assert.equal(rawHex(`a: '#FFFFFF', b: "#0f0", c: themed('#111827', colors.textPrimary)`), 2);
});
