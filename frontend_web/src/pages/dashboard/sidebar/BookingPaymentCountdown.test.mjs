import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { createHookScheduler, jsx } from '../../../../../frontend_mobile/scripts/m4-notification-harness.cjs';

function load(path, imports = {}, globals = {}) {
    const url = new URL(path, import.meta.url);
    const { outputText } = ts.transpileModule(fs.readFileSync(url, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    });
    const exports = {};
    vm.runInNewContext(outputText, {
        exports, ...globals,
        require(name) {
            assert.ok(name in imports, `Unexpected module: ${name}`);
            return imports[name];
        },
    }, { filename: url.pathname });
    return exports;
}

const shared = load('../../../../../shared-core/src/domains/shifts/paymentCountdown.ts');
const install = (now, react = React, window = {}) => load('./BookingPaymentCountdown.tsx', {
    react, 'react/jsx-runtime': jsxRuntime, '@mui/material': { Typography: ({ children }) => React.createElement('p', null, children) },
    '@chemisttasker/shared-core': shared,
}, { Date: { now }, window });
const h = React.createElement;
const epoch = Date.parse('2026-12-02T00:00:00Z');
const deadline = minutes => new Date(epoch + minutes * 60_000).toISOString();

test('GM15-47 revised dates render required cancellation pay and send only the reviewed proposal and terms version', async () => {
    const engine = createHookScheduler(), writes = [], reads = [];
    let generation = 1, refreshes = 0;
    let returnedVersion = 'obsolete';
    const { AwaitingBookingReview } = load('./AwaitingBookingReview.tsx', {
        react: engine.react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
        '@mui/material': Object.fromEntries(['Alert','Button','Checkbox','FormControlLabel','Stack','Typography'].map(key => [key,key])),
        '@chemisttasker/shared-core': { offerConfirmationDeadline: () => null,
            fetchShiftOffersService: async options => {
                reads.push(JSON.parse(JSON.stringify(options)));
                return [{ ...offer, reducedDateProposal: { ...proposal, version: returnedVersion } }];
            },
            decideReducedShiftDates: async (...args) => writes.push(JSON.parse(JSON.stringify(args))) },
        './BookingPaymentCountdown': { BookingPaymentClock: ({ children }) => children, BookingPaymentCountdown: 'Countdown' },
        '../shiftCenter/BookingAgreements': { BookingAgreements: 'BookingAgreements' },
        './ActiveShiftsPage/utils/activeShiftRuntime': { formatAuSlotDateTime: row => row.date },
        '../../../../landing_next/shared/browser-session': { getSessionGeneration: () => generation, watchSession: () => () => {} },
    });
    const policy = { policyVersion:'policy-v1', noticeBands:[{minimumNoticeHours:24, percent:10}],
        beforeStartPercent:15, atOrAfterStartPercent:20 };
    const proposal = { version:'dates-v1', termsVersion:'terms-v2', cancellationPolicyConsentRequired:true,
        cancellationCompensation:policy, occurrences:[{slotId:7,date:'2026-12-03'}] };
    const listProposal = { version:proposal.version, occurrences:proposal.occurrences, cancellationPolicyReviewMayBeRequired:true };
    let offer = { id:11, user:57, shift:7, status:'ACCEPTED_AWAITING_PAYMENT', reducedDateProposal: listProposal };
    const Host = () => jsx(AwaitingBookingReview, { offers:[offer], onChanged: async () => { refreshes++; } });
    const button = (tree,label) => tree.find(node => node.type === 'Button' && node.props.children === label).props;
    let rendered = await engine.settle(Host);
    assert.equal(button(rendered, 'Agree to revised dates').disabled, true);
    assert.equal(button(rendered, 'Keep accepted dates').disabled, false, 'declining does not require assent');
    assert.doesNotMatch(JSON.stringify(rendered), /Cancellation pay/);
    button(rendered, 'Review cancellation policy').onClick(); rendered = await engine.settle(Host);
    assert.match(JSON.stringify(rendered), /couldn’t verify the current dates/);
    assert.equal(button(rendered, 'Agree to revised dates').disabled, true, 'changed exact detail must never mean old unrestricted acceptance');
    returnedVersion = proposal.version;
    button(rendered, 'Review cancellation policy').onClick(); rendered = await engine.settle(Host);
    assert.deepEqual(reads, Array.from({length:2}, () => ({status:'ACCEPTED_AWAITING_PAYMENT',offerIds:[11]})));
    assert.match(JSON.stringify(rendered), /not the platform fee/);
    const assent = rendered.find(node => node.type === 'FormControlLabel');
    assent.props.control.props.onChange({}, true);
    rendered = await engine.settle(Host);
    const accept = button(rendered, 'Agree to revised dates');
    assert.equal(accept.disabled, false);
    accept.onClick(); await engine.settle(Host);
    assert.deepEqual(writes, [[11,'dates-v1','accept',{ cancellationPolicyAccepted:true, termsVersion:'terms-v2' }]]);
    assert.equal(refreshes, 1);
    generation++;
    accept.onClick(); await engine.settle(Host);
    assert.equal(writes.length, 1);
    engine.unmount();
    offer = { ...offer, reducedDateProposal: { version:'legacy', occurrences:proposal.occurrences } };
    rendered = await engine.settle(Host);
    assert.equal(rendered.filter(node => node.type === 'FormControlLabel').length, 0);
    button(rendered, 'Agree to revised dates').onClick(); await engine.settle(Host);
    assert.deepEqual(writes[1], [11,'legacy','accept']);
    assert.equal(reads.length, 2);
    engine.unmount();
});

test('worker waiting offer renders the saved deadline, not acceptance expiry or already confirmed time', () => {
    const display = install(() => epoch);
    const { AwaitingBookingReview } = load('./AwaitingBookingReview.tsx', {
        react: React, 'react/jsx-runtime': jsxRuntime,
        '@mui/material': Object.fromEntries(['Alert', 'Button', 'Stack', 'Typography'].map(key => [key, 'div'])),
        '@chemisttasker/shared-core': { offerConfirmationDeadline: shared.offerConfirmationDeadline,
            decideReducedShiftDates: () => assert.fail('render must not write') },
        './BookingPaymentCountdown': display,
        '../shiftCenter/BookingAgreements': { BookingAgreements: () => h('div', null, 'Booking agreements') },
        './ActiveShiftsPage/utils/activeShiftRuntime': { formatAuSlotDateTime: () => '' },
        '../../../../landing_next/shared/browser-session': { getSessionGeneration: () => 1, watchSession: () => () => {} },
    });
    // Supply actual mocked leaf agreement only, not the awaiting view or deadline policy.
    const props = { id: 11, shift: 7, status: 'ACCEPTED_AWAITING_PAYMENT', expiresAt: deadline(5), payByAt: deadline(25) };
    const html = renderToStaticMarkup(h(AwaitingBookingReview, { offers: [props], onChanged: async () => {} }));
    assert.match(html, /Awaiting confirmation/);
    assert.match(html, /Booking agreements/);
    assert.match(html, /25 min left to confirm/);
    assert.doesNotMatch(html, /aria-live|\b5 min left/);
    const modern = renderToStaticMarkup(h(AwaitingBookingReview, { offers: [{ ...props, paymentDueAt: deadline(-1) }], onChanged: async () => {} }));
    assert.match(modern, /The pharmacy still needs to confirm the booking/);
    assert.doesNotMatch(modern, /deadline has passed|left to (confirm|pay)/);
    for (const offer of [{ ...props, payByAt: undefined }, { ...props, status: 'ACCEPTED' }]) {
        assert.equal(renderToStaticMarkup(h(display.BookingPaymentClock, { enabled: false }, h(display.BookingPaymentCountdown, { offer }))), '');
    }
});

test('manager review uses only exact selected rows and never labels an elapsed deadline as cancelled', () => {
    const options = [{ offerId: 7, payByAt: deadline(25) }, { offerId: 5, payByAt: deadline(40) }, { offerId: 9, payByAt: deadline(5) }];
    function rendered(at, offerIds, selection = options, quote = undefined) {
        const { BookingPaymentClock, SelectedBookingPaymentCountdown } = install(() => at);
        return renderToStaticMarkup(h(BookingPaymentClock, { enabled: true }, h(SelectedBookingPaymentCountdown, { options: selection, offerIds, quote })));
    }
    assert.match(rendered(epoch, [5, 7]), /Earliest selected deadline: 25 min/);
    assert.equal(rendered(epoch, [5, 7]), rendered(epoch, [7, 5]));
    assert.equal(rendered(epoch, [5, 77]), '');
    assert.equal(rendered(epoch, [5, 7], [{ offerId: 7, payByAt: 'unknown' }, options[1]]), '');
    assert.match(rendered(epoch + 25 * 60_000, [7]), /Check the booking status/);
    assert.doesNotMatch(rendered(epoch + 25 * 60_000, [7]), /cancelled|released|aria-live/);
    assert.match(rendered(epoch, [5, 7], options, { free: false, dueAt: deadline(10) }), /10 min left to pay/);
    assert.doesNotMatch(rendered(epoch, [5, 7], options, { free: false, dueAt: deadline(10) }), /25 min|Earliest selected/);
    assert.match(rendered(epoch, [7], [], { free: true, dueAt: deadline(55) }), /55 min left to confirm/);
    assert.equal(rendered(epoch, [7], options, { free: true, dueAt: null }), '');
    assert.match(rendered(epoch, [7], options, { free: false }), /25 min left to confirm/);
});

test('a modern manager row describes the card/Pills deadline only until an exact fee mode is known', () => {
    const option = { offerId: 7, payByAt: deadline(25), paymentDueAt: deadline(10) };
    const render = (now, row) => {
        const { BookingPaymentClock, BookingPaymentCountdown } = install(() => now);
        return renderToStaticMarkup(h(BookingPaymentClock, { enabled: true }, h(BookingPaymentCountdown, { option: row })));
    };
    assert.match(render(epoch, option), /10 min left to pay by card or Pills/);
    assert.match(render(epoch + 600_000, option), /card or Pills payment deadline has passed\. Check the booking options/);
    assert.doesNotMatch(render(epoch + 600_000, option), /confirm|cancelled|released/);
    assert.match(render(epoch, { ...option, confirmationMethod: 'trial' }), /25 min left to confirm/);
    assert.equal(render(epoch, { ...option, paymentDueAt: '2026-12-02T12:00:00' }), '');
});

test('the clock creates no timer when disabled and uses the current time and cleans up when enabled', () => {
    const intervals = [], clears = [], effects = [], updates = [];
    let now = epoch;
    const { BookingPaymentClock } = install(() => now, {
        ...React, useState: init => [init(), value => updates.push(value)], useEffect: cb => effects.push(cb),
    }, { setInterval: cb => { intervals.push(cb); return 1; }, clearInterval: id => clears.push(id) });
    BookingPaymentClock({ enabled: false, children: null });
    assert.equal(effects.shift()(), undefined);
    assert.equal(intervals.length, 0);
    BookingPaymentClock({ enabled: true, children: null });
    const cleanup = effects.shift()();
    assert.equal(intervals.length, 1);
    now += 120_000; intervals[0]();
    assert.equal(updates.at(-1), now);
    cleanup();
    assert.deepEqual(clears, [1]);
});
