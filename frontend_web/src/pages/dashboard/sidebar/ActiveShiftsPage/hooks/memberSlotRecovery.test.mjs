import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { createHookScheduler, deferred, jsx } from '../../../../../../../frontend_mobile/scripts/m4-notification-harness.cjs';

const locum = 'LOCUM_CASUAL', permanent = 'FULL_PART_TIME';
const shift = { id: 51, pharmacy: 101, visibility: locum, allowedEscalationLevels: [permanent, locum], slots: [{ id: 61 }, { id: 62 }] };
const first = { userId: 81, status: 'interested' }, sameDate = { userId: 83, status: 'interested' }, second = { userId: 82, status: 'interested' };
const label = (id, level) => `${id}_${level}`;
const before = { shifts: [shift], levels: {}, selectedSlots: { 51: 62 } };

function createFixture() {
    const engine = createHookScheduler(), reads = [], targeted = [];
    let session = 1;
    const makeScope = pharmacyId => ({ pharmacyId, session, readSession: () => session });
    const state = { ...before, scope: makeScope(101) };
    const code = ts.transpileModule(readFileSync(new URL('./useTabData.ts', import.meta.url), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const module = { exports: {} };
    vm.runInNewContext(code, {
        module, exports: module.exports, Map, console,
        require(name) {
            if (name === 'react') return engine.react;
            if (name === '../utils/shiftHelpers') return {
                PUBLIC_LEVEL_KEY: 'PLATFORM', getCurrentLevelKey: value => value.visibility,
                deriveLevelSequence: () => [permanent, locum],
            };
            if (name === '@chemisttasker/shared-core') return {
                fetchShiftInterests: async () => [],
                fetchShiftMemberStatus(id, args) {
                    const ref = { id, ...args };
                    reads.push(ref);
                    if (args.visibility === locum && args.slotId === 62) {
                        const operation = deferred();
                        targeted.push(operation);
                        if (targeted.length === 1) operation.reject({ status: 503 });
                        return operation.promise;
                    }
                    return Promise.resolve(args.slotId === 61 ? args.visibility === locum ? [first] : [] : [sameDate]);
                },
            };
            throw new Error(`Unexpected import ${name}`);
        },
    });
    let hook;
    const Fixture = () => {
        hook = module.exports.useTabData(state.shifts, state.levels, label, state.scope, state.selectedSlots);
        return jsx('Fixture', {});
    };
    return { state, reads, targeted, render: async () => { await engine.settle(Fixture); return hook; },
        advanceSession: () => { session++; }, makeScope, unmount: engine.unmount };
}
const invoke = hook => hook.retryMemberSlot(51, 62, locum, locum);
const slotIssue = hook => hook.tabData['51_LOCUM_CASUAL']?.memberSlotIssues?.[62];

test('only the requested audience/date reload, retaining genuine rows and treating forbidden as terminal', async () => {
    const f = createFixture();
    let hook = await f.render();
    assert.equal(slotIssue(hook), 'retryable');
    assert.equal(hook.tabData['51_LOCUM_CASUAL'].membersBySlot[61][0], first);
    assert.equal(hook.tabData['51_FULL_PART_TIME'].membersBySlot[62][0], sameDate);
    assert.equal(hook.tabData['51_LOCUM_CASUAL'].membersBySlot[62], undefined);
    const attempt = invoke(hook);
    void invoke(hook);
    hook = await f.render();
    assert.equal(slotIssue(hook), 'checking');
    assert.deepEqual(f.reads.at(-1), { id: 51, slotId: 62, visibility: locum });
    assert.equal(f.reads.length, 5);
    f.targeted[1].reject({ status: 403 });
    await attempt;
    hook = await f.render();
    assert.equal(slotIssue(hook), 'unavailable');
    await invoke(hook);
    assert.equal(f.reads.length, 5);
    assert.equal(hook.tabData['51_LOCUM_CASUAL'].membersBySlot[62], undefined);
    f.unmount();
});

test('success patches its original slot only and adjacent selection cannot replay old retry action', async () => {
    const f = createFixture();
    let hook = await f.render();
    const prior = hook;
    const attempt = invoke(hook);
    f.state.selectedSlots = { 51: 61 };
    await f.render();
    await invoke(prior);
    assert.equal(f.reads.length, 5);
    f.targeted[1].resolve([second]);
    await attempt;
    hook = await f.render();
    assert.equal(slotIssue(hook), undefined);
    assert.equal(hook.tabData['51_LOCUM_CASUAL'].membersBySlot[61][0], first);
    assert.equal(hook.tabData['51_LOCUM_CASUAL'].membersBySlot[62][0], second);
    assert.equal(hook.tabData['51_FULL_PART_TIME'].membersBySlot[62][0], sameDate);
    f.unmount();
});

test('different role view, session and site refuse retained or late scoped member results', async () => {
    for (const change of ['role', 'session', 'site', 'unmount']) {
        const f = createFixture();
        const prior = await f.render();
        const attempt = invoke(prior);
        if (change === 'role') f.state.levels = { 51: permanent };
        if (change === 'session') { f.advanceSession(); f.state.scope = f.makeScope(101); }
        if (change === 'site') f.state.scope = f.makeScope(102);
        if (change === 'unmount') f.unmount();
        else await f.render();
        const reads = f.reads.length;
        await invoke(prior);
        assert.equal(f.reads.length, reads);
        f.targeted[1].resolve([second]);
        await attempt;
        if (change !== 'unmount') {
            const fresh = await f.render();
            assert.equal(fresh.tabData['51_LOCUM_CASUAL']?.membersBySlot?.[62], undefined, change);
            f.unmount();
        }
    }
});
