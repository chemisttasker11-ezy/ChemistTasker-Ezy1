import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHookScheduler, deferred, jsx } from '../../../../frontend_mobile/scripts/m4-notification-harness.cjs';

const sources = ['./ProprietorVerification.tsx','../../../../frontend_mobile/roles/shared/pharmacies/ProprietorVerification.tsx']
    .map(path => fs.readFileSync(new URL(path, import.meta.url), 'utf8'));
const marker = 'New trades for ordinary goods are paused';
const timestamp = '2026-12-02T20:02:03Z';
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node)
    : Array.isArray(node) ? node.map(text).join(' ') : node && typeof node === 'object' ? text(node.props?.children) : '';
const found = (tree, value) => tree.some(node => text(node).includes(value));
function mount(native) {
    const h = createHookScheduler(), module = {exports:{}}, calls = [], writes = [], activeListeners = new Set();
    let id = '101', focused = true, generation = 1;
    const generic = new Proxy({}, {get: (_, key) => String(key)});
    const mocks = {react: h.react, 'react/jsx-runtime': {jsx, jsxs: jsx, Fragment: 'Fragment'},
        '@mui/material': generic, 'react-native-paper': generic,
        'react-native': {View: 'View', AppState: {addEventListener(event, fn) {
            assert.equal(event, 'change'); activeListeners.add(fn); return {remove: () => activeListeners.delete(fn)};
        }}},
        'expo-router': {useIsFocused: () => focused}, '@/context/AuthContext': {useAuth: () => ({user: {id: 1}})},
        '@react-native-community/netinfo': {useNetInfo: () => ({isConnected: true})},
        '@chemisttasker/shared-core': {
            proprietorRequestIsCurrent() { const start = generation; return () => start === generation; },
            getPharmacyById(id, signal) { const req = {id, signal, ...deferred()}; calls.push(req); return req.promise; },
            confirmPharmacyProprietor(...args) { const req = {args, ...deferred()}; writes.push(req); return req.promise; },
        },
    };
    const component = ts.transpileModule(sources[Number(native)], {compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
    }}).outputText;
    vm.runInNewContext(component, {module, exports: module.exports,
        require(name) { assert.ok(name in mocks, name); return mocks[name]; },
        AbortController, Date, Number, setTimeout: () => 1, clearTimeout: () => {},
    });
    const Panel = () => jsx(module.exports.ProprietorVerification, {pharmacyId: id});
    return { calls, writes, render: () => h.settle(Panel), switchSite: value => { id = value; },
        changeSession: () => { generation++; }, setFocus: value => { focused = value; },
        appState: value => { for (const fn of activeListeners) fn(value); }, unmount: h.unmount };
}
const press = (tree, label, native) => tree.find(node => node.type === 'Button' && text(node) === label).props[native?'onPress':'onClick']();
const profile = (id, fields = {}) => ({id: Number(id), can_edit: true, proprietor: null, ...fields});
const review = { marketplace_rereview_required_at: timestamp };
const proprietor = {id: 7, first_name: 'Synthetic', last_name: 'Proprietor', ahpra_number: 'PHA-test',
    ahpra_status: 'pending', confirmed_at: timestamp, verified: false };

for (const native of [false,true]) {
    const platform = native ? 'Expo' : 'Vite';
    test(platform + ' Marketplace status is bound to the exact authorized pharmacy/session and not a proprietor result', async () => {
        const app = mount(native);
        await app.render();
        assert.equal(app.calls.length, 1);
        app.calls[0].resolve(profile('101', {...review, proprietor}));
        let tree = await app.render();
        assert.ok(found(tree, 'Marketplace review'));
        assert.ok(found(tree, 'for this pharmacy'));
        assert.ok(found(tree, marker));
        assert.ok(found(tree, 'You can still message and arrange pickups for existing agreements.'));
        assert.ok(found(tree, 'Proprietor checks are incomplete.'));
        assert.ok(!found(tree, 'marketplace_rereview_required_at'));
        press(tree, 'Recheck AHPRA', native);
        app.writes[0].resolve({...proprietor, ahpra_status: 'verified', verified: true});
        tree = await app.render();
        assert.ok(found(tree, marker));
        press(tree, 'Refresh status', native);
        app.calls[1].resolve(profile('101', {marketplace_rereview_required_at:'invalid'}));
        tree = await app.render();
        assert.ok(!found(tree, marker));
        press(tree, 'Refresh status', native);
        app.calls[2].resolve(profile('101', {...review, can_edit: false}));
        tree = await app.render();
        assert.ok(!found(tree, marker));
        app.switchSite('102'); await app.render();
        app.calls[3].resolve(profile('101', review));
        tree = await app.render();
        assert.ok(!found(tree, marker));
        press(tree, 'Refresh status', native);
        app.changeSession();
        app.calls[4].resolve(profile('102', review));
        tree = await app.render();
        assert.ok(!found(tree, marker));
        assert.equal(app.writes.length, 1);
        app.unmount();
    });
    test(platform + ' removes the review status when a proprietor action reports the site is no longer authorized', async () => {
        const app = mount(native);
        await app.render();
        app.calls[0].resolve(profile('101', {...review, proprietor}));
        let tree = await app.render();
        assert.ok(found(tree, marker));
        press(tree, 'Recheck AHPRA', native);
        app.writes[0].reject(Object.assign(Error('No access'), {status:403}));
        tree = await app.render();
        assert.ok(!found(tree, marker));
        app.unmount();
    });
}

test('Expo return and app resume refresh the same authorized profile, with no polling or writes', async () => {
    const app = mount(true);
    await app.render();
    app.calls[0].resolve(profile('101'));
    let tree = await app.render();
    assert.ok(!found(tree, marker));
    app.setFocus(false); await app.render(); app.appState('active');
    assert.equal(app.calls.length, 1);
    app.setFocus(true); await app.render();
    assert.equal(app.calls.length, 2);
    app.calls[1].resolve(profile('101', review));
    tree = await app.render(); assert.ok(found(tree, marker));
    app.appState('background'); assert.equal(app.calls.length, 2);
    app.appState('active'); assert.equal(app.calls.length, 3);
    app.calls[2].resolve(profile('101', {marketplace_rereview_required_at: null}));
    tree = await app.render(); assert.ok(!found(tree, marker));
    assert.equal(app.writes.length, 0);
    app.unmount(); app.appState('active'); assert.equal(app.calls.length, 3);
});
