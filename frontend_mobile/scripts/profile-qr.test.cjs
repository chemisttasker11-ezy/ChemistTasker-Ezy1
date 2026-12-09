const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHookScheduler, load, jsx, deferred } = require('./m4-notification-harness.cjs');
const plain = value => JSON.parse(JSON.stringify(value));
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : Array.isArray(node) ? node.map(text).join(' ') : node && typeof node === 'object' ? [node.props?.title, node.props?.error, text(node.props?.children)].filter(Boolean).join(' ') : '';
const token = '11111111-1111-4111-8111-111111111111';
const ownerToken = '22222222-2222-4222-8222-222222222222';
const pharmacy = { id: 4, name: 'Synthetic Pharmacy', suburb: 'Southport', state: 'QLD' };
const code = load('features/profileQr/code.ts', {});

test('profile QR contains only the opaque identity and rejects foreign links, duplicated tokens and hidden navigation', () => {
  const url = code.profileQrUrl(token); assert.equal(url, `frontendmobile:///profile/network?token=${token}`);
  assert.equal(code.parseProfileQr(url), token); assert.equal(code.parseProfileQr(token.toUpperCase()), token);
  for (const value of [null, '', '../profile', `https://evil.example/profile/network?token=${token}`, `frontendmobile://evil.example/profile/network?token=${token}`,
    `${url}&token=${ownerToken}`, `${url}&returnTo=https://evil.example`, `${url}#private`, `frontendmobile:///profile/network/../network?token=${token}`, 'other-person@example.test']) {
    assert.equal(code.parseProfileQr(value), null, String(value));
  }
  assert.equal(code.profileQrUrl('worker@example.test'), null);
});

function harness({ kind = 'worker', initial = undefined } = {}) {
  const hooks = createHookScheduler(), calls = [];
  hooks.focus();
  const state = { user: { id: 7, role: kind === 'worker' ? 'OWNER' : 'PHARMACIST' }, generation: 0, params: initial ? { token: initial } : {},
    own: { kind: kind === 'worker' ? 'pharmacy' : 'worker', token: null, enabled: false, pharmacy_ids: [], eligible_pharmacies: [pharmacy], available_kinds: [kind === 'worker' ? 'pharmacy' : 'worker'] },
    resolved: { kind, profile: { display_name: 'Synthetic Professional', role: kind === 'worker' ? 'PHARMACIST' : 'PHARMACY_REPRESENTATIVE' }, pharmacies: [pharmacy] },
    permission: false, grant: true, resolveError: null, actionError: null, ownActionError: null, pendingPermission: null, pendingResolve: null, pendingAction: null, prompts: 0, encoded: [] };
  const api = {
    getProfileQr: async selected => { calls.push(['own', selected]); return plain(state.own); },
    createProfileQr: async selected => { calls.push(['create', selected]); state.own = { ...state.own, token: ownerToken, enabled: true }; return plain(state.own); },
    updateProfileQr: async values => { calls.push(['update', plain(values)]); if (state.ownActionError) throw state.ownActionError; state.own = { ...state.own, ...values }; return plain(state.own); },
    rotateProfileQr: async selected => { calls.push(['rotate', selected]); state.own.token = token; return plain(state.own); },
    resolveProfileQr: async value => { calls.push(['resolve', value]); if (state.pendingResolve) return state.pendingResolve.promise; if (state.resolveError) throw state.resolveError; return plain(state.resolved); },
    inviteProfileQr: async values => { calls.push(['invite', plain(values)]); if (state.pendingAction) return state.pendingAction.promise; if (state.actionError) throw state.actionError; return { kind: 'invitation', id: 81, pharmacy_id: values.pharmacy_id, status: 'PENDING', replayed: false }; },
    applyProfileQr: async values => { calls.push(['apply', plain(values)]); if (state.pendingAction) return state.pendingAction.promise; if (state.actionError) throw state.actionError; return { kind: 'application', id: 82, pharmacy_id: values.pharmacy_id, status: 'PENDING', replayed: false }; },
  };
  const paper = { Button: 'Button', Text: 'Text', Checkbox: { Item: 'Checkbox.Item' } };
  const native = { Platform: { OS: 'android' }, View: 'View', StyleSheet: { create: value => value, absoluteFill: {} },
    AppState: { currentState: 'active', addEventListener: (_name, listener) => { state.appListener = listener; return { remove: () => { state.appListener = null; } }; } },
    useWindowDimensions: () => ({ width: 390 }), Linking: { openSettings: async () => calls.push(['settings']) } };
  const parity = Object.fromEntries(['ActionButtons', 'DataRow', 'Field', 'InfoNote', 'ParityPage', 'Section'].map(name => [name, name]));
  const storage = new Map([['REFRESH_KEY', `dummy.${Buffer.from(JSON.stringify({ user_id: 7, sid: 'a'.repeat(32) })).toString('base64url')}.dummy`]]);
  const secure = { getItemAsync: async key => storage.get(key) ?? null, setItemAsync: async (key, value) => { storage.set(key, value); }, deleteItemAsync: async key => { storage.delete(key); }, WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'device-only' };
  const scope = load('utils/pendingSessionScope.ts', {
    'expo-secure-store': secure, 'react-native': native,
    './apiUrl': { resolveApiBaseUrl: () => 'https://api.synthetic.test/api/v1' },
  }, { Buffer });
  const pending = load('features/profileQr/pending.ts', {
    'expo-secure-store': secure, 'react-native': native, '../../utils/pendingSessionScope': scope,
  }, { Buffer });
  const modules = { react: hooks.react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': native, 'react-native-paper': paper,
    '@chemisttasker/shared-core': api, '@/utils/authSession': { getSessionGeneration: () => state.generation },
    '../parity/ParityUI': parity, './code': code, './pending': pending, 'expo-crypto': { randomUUID: () => '33333333-3333-4333-8333-333333333333' },
    'react-native-svg': { __esModule: true, default: 'Svg', Path: 'Path', Rect: 'Rect' },
    '../parity/ShareQr': { buildQrMatrix: value => { if (!value) return null; state.encoded.push(value); return { count: 3, path: 'M1 1h1v1h-1z' }; } },
  };
  const Own = load('features/profileQr/OwnProfileQr.tsx', modules).default;
  const Connection = load('features/profileQr/ProfileQrConnection.tsx', modules).default;
  const screen = load('features/profileQr/ProfileNetworkingScreen.tsx', { ...modules,
    '@/components/ui': { ContentState: 'ContentState' },
    '@/utils/mobilePersona': load('utils/mobilePersona.ts', {
      '@react-native-async-storage/async-storage': {}, '@chemisttasker/shared-core': {},
    }),
    'expo-router': { useFocusEffect: hooks.useFocusEffect, useLocalSearchParams: () => state.params, useRouter: () => ({ replace: path => calls.push(['replace', path]) }) }, '@/context/AuthContext': { useAuth: () => ({ user: state.user }) },
    '@/constants/tokens': { colors: { textPrimary: '#111' }, radius: { card: 12 }, space: { sm: 8 } },
    'expo-camera': { CameraView: 'CameraView', useCameraPermissions: () => [{ granted: state.permission, status: state.permission ? 'granted' : 'denied' },
      async () => { state.prompts++; if (state.pendingPermission) return state.pendingPermission.promise; state.permission = state.grant; return { granted: state.grant }; }] },
    './OwnProfileQr': { __esModule: true, default: Own }, './ProfileQrConnection': { __esModule: true, default: Connection },
  }).default;
  const settle = async () => { await new Promise(setImmediate); return hooks.settle(screen); };
  const button = async label => { const row = (await settle()).find(node => node.type === 'Button' && text(node).replace(/\s+/g, ' ').trim() === label); assert.ok(row, label); return row; };
  const press = async label => { const row = await button(label); assert.notEqual(row.props.disabled, true, label); row.props.onPress(); return settle(); };
  const scan = async value => { await press('Scan profile QR'); const camera = (await settle()).find(node => node.type === 'CameraView'); assert.ok(camera); camera.props.onBarcodeScanned({ data: value }); return settle(); };
  return { hooks, state, calls, native, storage, pending, settle, button, press, scan };
}

test('loading own code is side-effect-free and never requires a public Talent listing', async () => {
  const h = harness(); await h.settle(); assert.deepEqual(h.calls, [['own', undefined]]); assert.equal(h.state.prompts, 0); h.hooks.unmount();
});
test('owner scans worker and explicitly sends a targeted invitation with no private identity in request', async () => {
  const h = harness(); const preview = await h.scan(code.profileQrUrl(token));
  assert.match(text(preview), /Synthetic Professional/); assert.equal(h.calls.some(row => row[0] === 'invite'), false);
  const result = await h.press('Send favourite invitation');
  const request = h.calls.find(row => row[0] === 'invite')[1]; assert.deepEqual(Object.keys(request).sort(), ['pharmacy_id', 'request_id', 'token']);
  assert.equal(request.pharmacy_id, 4); assert.equal(request.token, token); assert.match(text(result), /must accept/); h.hooks.unmount();
});
test('worker scans owner and submits through the canonical application path with explicit consent', async () => {
  const h = harness({ kind: 'pharmacy' }); await h.scan(code.profileQrUrl(ownerToken));
  assert.equal(h.calls.some(row => row[0] === 'apply'), false);
  const field = (await h.settle()).find(row => row.type === 'Field' && row.props.label.startsWith('Date of birth'));
  field.props.onChangeText('1990-02-01'); const result = await h.press('Submit favourite application');
  const request = h.calls.find(row => row[0] === 'apply')[1]; assert.equal(request.application.date_of_birth, '1990-02-01');
  assert.equal(request.email, undefined); assert.equal(request.user_id, undefined); assert.match(text(result), /Approval is required/); h.hooks.unmount();
});
test('multiple authorized pharmacies require an explicit selection', async () => {
  const h = harness(); h.state.resolved.pharmacies.push({ ...pharmacy, id: 5, name: 'Second Pharmacy' });
  await h.scan(code.profileQrUrl(token)); assert.equal((await h.button('Send favourite invitation')).props.disabled, true);
  await h.press('Second Pharmacy · Southport QLD'); const result = await h.press('Send favourite invitation');
  assert.equal(h.calls.find(row => row[0] === 'invite')[1].pharmacy_id, 5); assert.match(text(result), /Invitation sent/); h.hooks.unmount();
});
test('permission denial and foreign QR never resolve or create a membership', async () => {
  const h = harness(); h.state.grant = false; assert.match(text(await h.press('Scan profile QR')), /Camera permission/);
  assert.equal(h.calls.some(row => row[0] === 'resolve'), false); h.state.grant = true;
  assert.match(text(await h.scan('https://evil.example')), /not a ChemistTasker profile QR/);
  assert.equal(h.calls.some(row => ['resolve', 'invite', 'apply'].includes(row[0])), false); h.hooks.unmount();
});
test('revoked QR displays recovery and exposes no prior profile', async () => {
  const h = harness(); h.state.resolveError = { status: 404, payload: { code: 'profile_qr_unavailable' } };
  const tree = await h.scan(code.profileQrUrl(token)); assert.match(text(tree), /current code/); assert.doesNotMatch(text(tree), /Synthetic Professional/); h.hooks.unmount();
});
test('unknown action outcome locks form and scanner and reuses exactly the same request', async () => {
  const h = harness({ kind: 'pharmacy' }); await h.scan(code.profileQrUrl(ownerToken)); h.state.actionError = Error('offline');
  await h.press('Submit favourite application'); assert.equal((await h.button('Scan profile QR')).props.disabled, true);
  assert.ok((await h.settle()).filter(row => row.type === 'Field').every(row => row.props.disabled));
  h.state.actionError = null; await h.press('Retry connection request');
  const requests = h.calls.filter(row => row[0] === 'apply'); assert.equal(requests.length, 2); assert.deepEqual(requests[0], requests[1]); h.hooks.unmount();
});
test('rapid invitation taps create only one request', async () => {
  const h = harness(); await h.scan(code.profileQrUrl(token)); h.state.pendingAction = deferred();
  const button = await h.button('Send favourite invitation'); button.props.onPress(); button.props.onPress(); await h.settle();
  assert.equal(h.calls.filter(row => row[0] === 'invite').length, 1);
  h.state.pendingAction.resolve({ kind: 'invitation', id: 8, pharmacy_id: 4, status: 'PENDING', replayed: false }); await h.settle(); h.hooks.unmount();
});
test('pharmacy code creation and sharing require explicit saved pharmacy selection', async () => {
  const h = harness(); await h.press('Create my profile QR'); assert.equal(h.state.encoded.length, 0);
  const choice = (await h.settle()).find(row => row.type === 'Checkbox.Item'); choice.props.onPress();
  assert.equal(h.state.encoded.length, 0); await h.press('Save shared pharmacies');
  assert.equal(h.state.encoded.at(-1), code.profileQrUrl(ownerToken));
  assert.deepEqual(h.calls.find(row => row[0] === 'update')[1], { kind: 'pharmacy', pharmacy_ids: [4] });
  await h.press('Disable my code'); assert.equal((await h.settle()).some(row => row.type === 'Svg'), false); h.hooks.unmount();
});
test('replacement revokes old code only after the explicit confirmation action', async () => {
  const h = harness({ kind: 'pharmacy' }); h.state.own = { ...h.state.own, token: ownerToken, enabled: true };
  await h.press('Replace my code'); assert.equal(h.calls.some(row => row[0] === 'rotate'), false);
  await h.press('Confirm replacement'); assert.equal(h.state.encoded.at(-1), code.profileQrUrl(token)); h.hooks.unmount();
});
test('account switch drops old resolve and mutation results', async () => {
  const h = harness(); h.state.pendingResolve = deferred(); await h.scan(code.profileQrUrl(token));
  h.state.user = { id: 99, role: 'PHARMACIST' }; h.state.generation++; await h.settle();
  h.state.pendingResolve.resolve(h.state.resolved); const tree = await h.settle();
  assert.doesNotMatch(text(tree), /Synthetic Professional/); assert.equal(h.calls.some(row => row[0] === 'invite'), false); h.hooks.unmount();
});
test('Explorer and web never load codes or request camera permission', async () => {
  for (const scenario of ['explorer', 'web']) {
    const h = harness(); if (scenario === 'explorer') h.state.user.role = 'EXPLORER'; else h.native.Platform.OS = 'web';
    const nodes = await h.settle();
    assert.deepEqual(h.calls, []);
    assert.equal(h.state.prompts, 0);
    const state = nodes.find(node => node.type === 'ContentState');
    assert.equal(state?.props.actionLabel, 'Back to my profile');
    state.props.onAction();
    assert.deepEqual(h.calls, [['replace', scenario === 'explorer' ? '/explorer/profile' : '/owner/profile']]);
    h.hooks.unmount();
  }
});

test('camera closes on route blur and app background and stale scan callbacks cannot resolve', async () => {
  for (const leave of ['route', 'background']) {
    const h = harness(); await h.press('Scan profile QR');
    const camera = (await h.settle()).find(row => row.type === 'CameraView'); assert.ok(camera);
    if (leave === 'route') h.hooks.blur();
    else { h.native.AppState.currentState = 'background'; h.state.appListener('background'); }
    camera.props.onBarcodeScanned({ data: code.profileQrUrl(token) });
    assert.equal((await h.settle()).some(row => row.type === 'CameraView'), false);
    assert.equal(h.calls.some(row => row[0] === 'resolve'), false); h.hooks.unmount();
  }
});
test('camera permission completion after leaving cannot reopen the camera on return', async () => {
  const h = harness(); h.state.pendingPermission = deferred(); await h.press('Scan profile QR');
  h.hooks.blur(); h.hooks.focus(); h.state.pendingPermission.resolve({ granted: true });
  assert.equal((await h.settle()).some(row => row.type === 'CameraView'), false); h.hooks.unmount();
});
test('a stale own-code action cannot mutate the new account before rerender', async () => {
  const h = harness(), stale = await h.button('Create my profile QR');
  h.state.generation++; h.state.user = { id: 9, role: 'OWNER' }; stale.props.onPress();
  await h.settle(); assert.equal(h.calls.some(row => row[0] === 'create'), false); h.hooks.unmount();
});

test('callbacks from a closed or replaced camera cannot change the current connection', async () => {
  const h = harness(); await h.press('Scan profile QR');
  const old = (await h.settle()).find(row => row.type === 'CameraView'); await h.press('Close scanner');
  old.props.onBarcodeScanned({ data: code.profileQrUrl(token) }); await h.settle();
  assert.equal(h.calls.some(row => row[0] === 'resolve'), false);
  await h.press('Scan profile QR'); old.props.onBarcodeScanned({ data: code.profileQrUrl(ownerToken) }); await h.settle();
  assert.equal(h.calls.some(row => row[0] === 'resolve'), false);
  const current = (await h.settle()).find(row => row.type === 'CameraView'); current.props.onBarcodeScanned({ data: code.profileQrUrl(token) });
  await h.settle(); assert.deepEqual(h.calls.filter(row => row[0] === 'resolve'), [['resolve', token]]); h.hooks.unmount();
});

test('reopening Profile QR recovers an unknown request before enabling a new scan', async () => {
  const h = harness(); await h.scan(code.profileQrUrl(token)); h.state.actionError = Error('response lost');
  await h.press('Send favourite invitation'); const sent = h.calls.find(row => row[0] === 'invite')[1];
  h.hooks.unmount(); h.hooks.focus(); const recovered = await h.settle();
  assert.match(text(recovered), /Saved connection request/); assert.doesNotMatch(text(recovered), /Synthetic Professional/);
  assert.equal((await h.button('Scan profile QR')).props.disabled, true);
  h.state.actionError = null; await h.press('Retry connection request');
  assert.deepEqual(h.calls.filter(row => row[0] === 'invite').map(row => row[1]), [sent, sent]);
  assert.equal((await h.button('Scan profile QR')).props.disabled, false);
  await h.press('Scan profile QR'); assert.ok((await h.settle()).find(row => row.type === 'CameraView')); h.hooks.unmount();
});

test('an incoming profile link waits for foreground before resolving once without submitting a connection', async () => {
  for (const before of ['background', 'inactive']) {
    const h = harness({ kind: 'pharmacy', initial: ownerToken }); h.native.AppState.currentState = before;
    await h.settle(); assert.equal(h.calls.some(row => row[0] === 'resolve'), false);
    h.native.AppState.currentState = 'active'; h.state.appListener('active');
    const tree = await h.settle();
    assert.deepEqual(h.calls.filter(row => row[0] === 'resolve'), [['resolve', ownerToken]]);
    assert.match(text(tree), /Apply to this pharmacy/);
    h.state.appListener('active'); await h.settle();
    assert.equal(h.calls.filter(row => row[0] === 'resolve').length, 1);
    assert.equal(h.calls.some(row => ['invite', 'apply'].includes(row[0])), false); h.hooks.unmount();
  }
});

test('retained controls for a previous code kind cannot mutate after another kind loads', async () => {
  const h = harness(); h.state.own = { ...h.state.own, token: ownerToken, enabled: true, pharmacy_ids: [4], available_kinds: ['worker', 'pharmacy'] };
  const stale = await h.button('Disable my code');
  h.state.own = { ...h.state.own, kind: 'worker', pharmacy_ids: [] }; await h.press('My worker code');
  stale.props.onPress(); await h.settle(); assert.equal(h.calls.some(row => row[0] === 'update'), false);
  await h.press('Disable my code');
  assert.deepEqual(h.calls.filter(row => row[0] === 'update'), [['update', { kind: 'worker', enabled: false }]]); h.hooks.unmount();
});

test('retained reload callbacks cannot restore the previous kind or run after unmount', async () => {
  const h = harness(); h.state.own = { ...h.state.own, token: ownerToken, enabled: true, pharmacy_ids: [4], available_kinds: ['worker', 'pharmacy'] };
  h.state.ownActionError = Error('offline'); await h.press('Disable my code');
  const staleReload = await h.button('Retry profile code'); h.state.ownActionError = null;
  h.state.own = { ...h.state.own, kind: 'worker', pharmacy_ids: [] }; await h.press('My worker code');
  const count = h.calls.filter(row => row[0] === 'own').length;
  staleReload.props.onPress(); await h.settle(); assert.equal(h.calls.filter(row => row[0] === 'own').length, count);
  assert.match(text(await h.settle()), /Receive a favourite invitation/);
  h.hooks.unmount(); staleReload.props.onPress(); await new Promise(setImmediate);
  assert.equal(h.calls.filter(row => row[0] === 'own').length, count);
});

test('cancelled replacement consent cannot be reused and current confirmation dispatches only once', async () => {
  const h = harness({ kind: 'pharmacy' }); h.state.own = { ...h.state.own, token: ownerToken, enabled: true };
  await h.press('Replace my code'); const stale = await h.button('Confirm replacement'), staleKeep = await h.button('Keep current code');
  await h.press('Keep current code'); stale.props.onPress(); await h.settle();
  assert.equal(h.calls.some(row => row[0] === 'rotate'), false);
  await h.press('Replace my code'); const current = await h.button('Confirm replacement');
  staleKeep.props.onPress(); stale.props.onPress(); await h.settle();
  assert.equal(h.calls.some(row => row[0] === 'rotate'), false);
  current.props.onPress(); current.props.onPress(); await h.settle();
  assert.deepEqual(h.calls.filter(row => row[0] === 'rotate'), [['rotate', 'worker']]); h.hooks.unmount();
});
