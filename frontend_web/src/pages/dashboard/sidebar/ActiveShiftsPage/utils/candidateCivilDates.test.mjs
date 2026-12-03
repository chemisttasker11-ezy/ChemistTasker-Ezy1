import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const { load, jsx } = require('../../../../../../../frontend_mobile/scripts/m4-notification-harness.cjs');

const source = '../frontend_web/src/pages/dashboard/sidebar/ActiveShiftsPage/components/';
const display = load('../frontend_web/src/utils/shiftDisplay.ts', {}, {}, ts);
const named = (...names) => Object.fromEntries(names.map((name) => [name, name]));
const common = {
  react: {},
  'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
  '@mui/material': named('Box', 'ButtonBase', 'Stack', 'Typography', 'Dialog', 'DialogTitle', 'DialogContent',
    'DialogActions', 'Button', 'Paper', 'Divider', 'CircularProgress', 'Rating', 'Skeleton', 'Pagination'),
  'lucide-react': named('Clock', 'Users', 'BellRing', 'CircleAlert', 'CreditCard', 'MapPin'),
  '../../../../../../utils/shiftDisplay': display,
};
const { SlotSelector } = load(source + 'Candidates/SlotSelector.tsx', {
  ...common,
  '../../../../shiftCenter/ShiftCentreParts': named('NewActivityBadge'),
  '../../../../../../components/ui/Hint': named('Hint', 'InfoHint'),
  '../../../../../../components/ui/tone': { toneColors: () => ({ fg: 'blue' }) },
}, {}, ts);
const { CounterOfferDialog } = load(source + 'Dialogs/CounterOfferDialog.tsx', {
  ...common,
  '../../../../../../components/ui/Pill': named('Pill'),
  './CandidateProfile': named('CandidateProfile'),
}, {}, ts);

function* nodes(node) {
  if (Array.isArray(node)) {
    for (const child of node) yield* nodes(child);
  } else if (node && typeof node === 'object') {
    yield node;
    yield* nodes(node.props?.children);
  }
}

function text(node) {
  if (Array.isArray(node)) return node.map(text).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return node && typeof node === 'object' ? text(node.props?.children) : '';
}

function inZone(name, tz, run) {
  test(name, () => {
    const previous = process.env.TZ;
    process.env.TZ = tz;
    try {
      run();
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
}

for (const tz of ['America/Los_Angeles', 'Pacific/Honolulu', 'Australia/Sydney']) {
  inZone(`slot selector keeps the pharmacy date, time and selection in ${tz}`, tz, () => {
    assert.match(display.formatShiftDate('2026-10-04'), /^Sun,? 4 Oct$/);
    const slots = [{ id: 53, date: '2026-10-04', start_time: '09:30:00', end_time: '16:45:00' }];
    const selected = [];
    const card = [...nodes(SlotSelector({
      slots, selectedSlotId: 53, onSelectSlot: (id) => selected.push(id),
    }))].find((node) => node.type === 'ButtonBase');
    assert.match(card.props['aria-label'], /^Sun 4 Oct, 09:30 – 16:45\./);
    assert.equal(card.props['aria-pressed'], true);
    card.props.onClick();
    assert.deepEqual(selected, [53]);
  });
  inZone(`counter offer keeps the pharmacy date and original proposal in ${tz}`, tz, () => {
    const offer = { id: 88, status: 'PENDING', _mappedSlots: [
      { slotId: 53, slotDate: '2026-10-04', proposedStart: '10:45:00', proposedEnd: '17:00:00', proposedRate: '65.00' },
      { slotId: 54, date: '2026-10-05', proposedStart: '07:00:00', proposedEnd: '08:00:00', proposedRate: '70.00' },
    ] };
    const accepted = [];
    const dialog = CounterOfferDialog({ open: true, offer, candidate: null, slotId: 53,
      workerRatingComments: [], workerCommentsPage: 1, workerCommentsPageCount: 1,
      onAccept: (row) => accepted.push(row), onClose() {}, onReject() {}, onPageChange() {},
    });
    const words = text(dialog);
    assert.match(words, /Sun.*4 Oct 2026/);
    assert.match(words, /10:45 – 17:00/);
    assert.match(words, /\$65\.00/);
    assert.doesNotMatch(words, /\$70\.00/);
    [...nodes(dialog)].find((node) => node.type === 'Button' && text(node) === 'Accept offer').props.onClick();
    assert.deepEqual(accepted, [offer]);
    assert.equal(accepted[0], offer);
  });
}
