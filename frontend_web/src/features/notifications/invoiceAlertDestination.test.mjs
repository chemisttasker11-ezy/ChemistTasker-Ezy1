import assert from 'node:assert/strict';
import test from 'node:test';
import { invoiceAlertDestination as resolve } from './invoiceAlertDestination.ts';

const inboxPath = '/dashboard/invoices';
const notice = { kind: 'invoice_revision_requested', finance_invoice_id: 12, invoice_id: 12 };
test('legacy invoice notices use the signed-in issuer role and canonical invoice ID', () => {
  assert.equal(resolve(inboxPath, notice, 'PHARMACIST'), '/dashboard/pharmacist/invoice?invoice=12');
  assert.equal(resolve(inboxPath, { kind: 'invoice_approved_for_payment', invoice_id: '12' }, 'OTHER_STAFF'), '/dashboard/otherstaff/invoice?invoice=12');
  assert.equal(resolve(inboxPath, notice, 'OWNER'), '/dashboard/alerts');
  assert.equal(resolve(inboxPath, notice, 'EXPLORER'), '/dashboard/alerts');
});
test('invalid invoice references never become URLs and unrelated notices keep their existing path', () => {
  for (const finance_invoice_id of [undefined, '12&role=admin', 0, -2, 12.3, false, '999999999999999999']) {
    assert.equal(resolve(inboxPath, { kind: notice.kind, finance_invoice_id }, 'PHARMACIST'), '/dashboard/pharmacist/invoice');
  }
  assert.equal(resolve(inboxPath, { ...notice, invoice_id: 13 }, 'PHARMACIST'), '/dashboard/pharmacist/invoice');
  assert.equal(resolve('/dashboard/alerts', notice, 'PHARMACIST'), undefined);
  assert.equal(resolve(inboxPath, {kind:'booking_note_added'}, 'PHARMACIST'), undefined);
});
