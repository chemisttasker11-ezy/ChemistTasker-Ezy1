import test from 'node:test';
import assert from 'node:assert/strict';
import { createHookScheduler, jsx, load } from '../../../scripts/m4-notification-harness.cjs';

const initial = {
    assignmentId: 1, offerId: 2, version: 'agreed', date: '2030-06-01',
    startTime: '09:00:00', endTime: '17:00:00', breakMinutes: 0, notes: '',
    timingChangesAllowed: true,
};

function mount(displayTimezone, side = 'manager') {
    const { react, settle } = createHookScheduler();
    const writes = [];
    const { BookingChanges } = load('roles/shared/shifts/BookingChanges.tsx', {
        react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
        'react-native': { View: 'View' },
        'react-native-paper': { Text: 'Text', Button: 'Button', TextInput: 'TextInput' },
        '@/constants/tokens': { space: { xs: 4, sm: 8 } },
        '@chemisttasker/shared-core': {
            async proposeBookedShiftChange(offerId, assignmentId, draft) {
                writes.push({ offerId, assignmentId, startTime: draft.startTime });
                return { startTime: '09:00:00', endTime: '17:00:00', breakMinutes: 0, notes: '',
                    proposal: { proposedBy: 'manager', expiresAt: '2099-01-01T00:00:00Z',
                        terms: { startTime: '10:00:00', endTime: '17:00:00', breakMinutes: 0, notes: '' } } };
            },
        },
    });
    const root = () => jsx(BookingChanges, { change: { ...initial, displayTimezone }, side });
    return { render: () => settle(root), writes };
}

const text = (tree, value) => tree.some(row => row.type === 'Text' && row.props.children === value);
const press = (tree, label) => tree.find(row => row.type === 'Button' && row.props.children === label).props.onPress();

test('manager keeps the accepted pharmacy zone through the edit and mutation response', async () => {
    const view = mount('Australia/Sydney');
    const label = 'Pharmacy time zone: Australia/Sydney';
    let tree = await view.render();
    assert.ok(text(tree, label));
    press(tree, 'Propose a booking change');
    tree = await view.render();
    assert.ok(text(tree, label));
    tree.find(row => row.type === 'TextInput' && row.props.label === 'Start time (HH:MM)').props.onChangeText('10:00');
    press(await view.render(), 'Send proposal');
    tree = await view.render();
    assert.ok(text(tree, label));
    assert.ok(text(tree, 'Waiting for the other party to respond.'));
    assert.deepEqual(view.writes, [{ offerId: 2, assignmentId: 1, startTime: '10:00' }]);
});

test('manager names an unavailable zone and worker keeps the time-zone label in the parent list', async () => {
    assert.ok(text(await mount(null).render(), 'Pharmacy time zone unavailable'));
    assert.ok(text(await mount(undefined).render(), 'Pharmacy time zone unavailable'));
    assert.ok(!text(await mount('Australia/Sydney', 'worker').render(), 'Pharmacy time zone: Australia/Sydney'));
});
