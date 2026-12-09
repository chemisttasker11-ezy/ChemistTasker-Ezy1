import { OtherStaffFinanceAccess } from '@/components/OtherStaffFinanceAccess';
import InvoiceList from '@/roles/shared/invoices/InvoiceList';

export default function OtherStaffInvoicesScreen() {
  return <OtherStaffFinanceAccess><InvoiceList basePath="/otherstaff/invoice" /></OtherStaffFinanceAccess>;
}
