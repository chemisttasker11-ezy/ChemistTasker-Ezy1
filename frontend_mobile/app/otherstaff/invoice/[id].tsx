import { OtherStaffFinanceAccess } from '@/components/OtherStaffFinanceAccess';
import React from 'react';
import InvoiceDetail from '@/roles/shared/invoices/InvoiceDetail';

export default function OtherStaffInvoiceDetailRoute() {
  return <OtherStaffFinanceAccess><InvoiceDetail basePath="/otherstaff/invoice" /></OtherStaffFinanceAccess>;
}
