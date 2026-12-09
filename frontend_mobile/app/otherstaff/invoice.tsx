import { OtherStaffFinanceAccess } from '@/components/OtherStaffFinanceAccess';
import React from 'react';
import InvoiceList from '@/roles/shared/invoices/InvoiceList';

export default function OtherStaffInvoiceRoute() {
  return <OtherStaffFinanceAccess><InvoiceList basePath="/otherstaff/invoice" /></OtherStaffFinanceAccess>;
}
