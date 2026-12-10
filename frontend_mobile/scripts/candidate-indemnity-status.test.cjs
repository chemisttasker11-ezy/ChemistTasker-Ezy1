const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, jsx } = require('./m4-notification-harness.cjs');

const names = value => Object.fromEntries(value.split(' ').map(name => [name, name]));
const jsxRuntime = { jsx, jsxs: jsx };
const profileLogic = load('../shared-core/src/domains/shifts/workProfile.ts', {
  '../../utils/serialization': load('../shared-core/src/utils/serialization.ts', { '../transport/application': { getSessionGeneration: () => 0 } }),
});
const shared = { ...profileLogic, dispensaryQualifications: [], normalizeVerification: () => null };
const web = load('../frontend_web/src/pages/dashboard/sidebar/ActiveShiftsPage/components/Dialogs/CandidateProfile.tsx', {
  '@mui/material': names('Avatar Box Chip Stack Typography'),
  'lucide-react': names('BriefcaseBusiness GraduationCap MapPin Wallet'),
  '@chemisttasker/shared-core': shared,
  '@chemisttasker/shared-ui/VerificationBadges': names('BadgeGuideLink VerificationBadges'),
  '@chemisttasker/shared-ui/WorkerSkills': names('WorkerSkillRows'),
  '../../../../../../components/ui/InitialsAvatar': names('InitialsAvatar'),
  'react/jsx-runtime': jsxRuntime,
}).CandidateProfile;
const expo = load('roles/shared/skills/CandidateWorkProfile.tsx', {
  react: {}, 'react/jsx-runtime': jsxRuntime,
  'react-native': { ...names('Image View'), StyleSheet: { create: x => x } },
  'react-native-paper': { Text: 'Text', Avatar: { Text: 'Avatar.Text' } },
  '@expo/vector-icons': names('MaterialCommunityIcons'),
  '@chemisttasker/shared-core': shared,
  '@/components/ui/Pill': names('Pill'),
  '@/constants/tokens': require('./tokens-fixture.cjs'),
  './VerificationBadges': names('BadgeGuideButton VerificationBadges'),
  './WorkerSkillRows': names('WorkerSkillRows'),
}).CandidateWorkProfile;

function find(value, type) {
  if (Array.isArray(value)) return value.flatMap(child => find(child, type));
  if (!value || typeof value !== 'object') return [];
  return value.type === type ? [value] : find(value.props?.children, type);
}

for (const [platform, render, badge] of [['Web', web, 'Chip'], ['Expo', expo, 'Pill']]) {
  test(`${platform} shows exact cover status received in the candidate review, not an insurance claim`, () => {
    for (const [status, label] of [
      ['shown', 'Indemnity cover: shown'], ['expired', 'Indemnity cover: expired'],
      ['missing', 'Indemnity cover: not shown'],
    ]) {
      const profile = profileLogic.normalizeShiftWorkProfile({ indemnity_status: status });
      const [cover] = find(render({ name: 'Synthetic Candidate', profile }), badge);
      assert.equal(cover.props.label, label);
      if (platform === 'Expo') assert.equal(cover.props.wrapLabel, true);
    }
    for (const status of [undefined, null, 'verified']) {
      assert.equal(find(render({ name: 'Synthetic Candidate', profile: { indemnityStatus: status } }), badge).length, 0);
    }
  });
}
