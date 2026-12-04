// Render the actual posting skills step with its child controls stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createHookScheduler, jsx } from '../../../frontend_mobile/scripts/m4-notification-harness.cjs';

test('posting skills step explains why pharmacy details help', () => {
  const jsx = (type, props) => ({ type, props });
  const imports = {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@mui/material': { Stack: 'Stack', Typography: 'Typography' },
    '../ShiftSkillPresetControls': { ShiftSkillPresetControls: 'controls' },
    '../ShiftRequirementsPicker': { default: 'picker', __esModule: true },
  };
  const source = readFileSync(new URL('./PostShiftSkillsStep.tsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports, require: name => imports[name] });
  const tree = module.exports.default({ initializedScopes: new Set(), roleNeeded: 'PHARMACIST', mustHave: [], niceToHave: [] });
  assert.equal(tree.props.children[0].props.children, 'Filling this in helps applicants understand what your pharmacy needs.');
});

test('first-time owner profile explains optional pharmacy details and continues without saving any', async () => {
  const hint = 'These details are optional and help applicants understand what your pharmacy needs.';
  const writes = [], destinations = [];
  const material = new Proxy({}, { get: (_, name) => String(name) });
  const h = createHookScheduler();
  const imports = {
    react: h.react,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@mui/material': material,
    '@mui/material/styles': { alpha: () => '#FFFFFF' },
    '../../components/AhpraStatus': 'AhpraStatus',
    '../../contexts/AhpraContext': { useAhpra: () => ({ refresh: async () => undefined }) },
    '../../constants/api': { API_BASE_URL: '/api/v1' },
    '@chemisttasker/shared-core': {
      getOnboardingDetail: async () => ({ first_name: 'Test', last_name: 'Owner', username: 'fictional-owner' }),
      getCurrentSubscription: async () => ({}),
      updateOnboardingForm: async (role, payload) => { writes.push({ role, payload }); return {}; },
    },
    'react-router-dom': { useNavigate: () => to => destinations.push(to) },
    '../../components/profilePhoto/ProfilePhotoUploader': 'ProfilePhotoUploader',
    '../../contexts/AuthContext': { useAuth: () => ({ user: { id: 7 }, setUser: () => {} }) },
    '../../hooks/useUnsavedChangesGuard': { UnsavedChangesBoundary: ({ children }) => children(),
      useUnsavedChangesGuard: () => ({ markClean() {} }) },
    '../../constants/ahpraConsent': { AHPRA_CONSENT_TEXT: '' },
    '../../components/AccountDeletionSection': 'AccountDeletionSection',
    './onboarding_pharmacist/IdentityV2': 'IdentityV2',
    '../../components/ui/BrandBanner': { brandPanelBackground: '#3C18A8' },
  };
  const source = readFileSync(new URL('../../src/pages/onboarding/OwnerOnboarding.tsx', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } });
  const module = { exports: {} };
  vm.runInNewContext(outputText, { module, exports: module.exports, require: name => imports[name],
    FormData, CustomEvent, URLSearchParams, window: { dispatchEvent() {}, location: { search: '' } } });
  const Page = module.exports.default;
  const firstOwner = () => jsx(Page, { standalone: true, onSuccessPath: '/setup/owner/pharmacies' });
  const first = await h.settle(firstOwner);
  const tips = first.filter(node => node.type === 'Typography' && String(node.props.children).includes(hint));
  assert.equal(tips.length, 1);
  assert.match(tips[0].props.children, /services and typical script volumes/);
  assert.equal(writes.length, 0);
  const submit = first.find(node => node.type === 'Button' && node.props.type === 'submit');
  assert.equal(submit.props.disabled, false);
  await first.find(node => node.type === 'Box' && node.props.component === 'form').props.onSubmit({ preventDefault() {} });
  const saved = await h.settle(firstOwner);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].role, 'owner');
  assert.ok(![...writes[0].payload.keys()].some(key => /brief|services|script_volume/.test(key)));
  saved.find(node => node.type === 'Snackbar').props.onClose();
  assert.deepEqual(destinations, ['/setup/owner/pharmacies']);
  h.unmount();
  const returning = await h.settle(() => jsx(Page, {}));
  assert.ok(!returning.some(node => node.type === 'Typography' && String(node.props.children).includes(hint)));
  h.unmount();
});
