import { CircularProgress, Container } from '@mui/material';
import { useLocation, useSearchParams } from 'react-router-dom';
import { getSessionGeneration } from '../../../../../landing_next/shared/browser-session';
import { useAuth } from '../../../../contexts/AuthContext';
import FinanceWorkspace from '../../../finance/FinanceWorkspace';
import FinanceTheme from '../../../finance/FinanceTheme';
import { isIssuerWorkspace } from '../../../../utils/invoiceIssuer';

export default function InvoiceManagePage() {
  const auth = useAuth();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  if (!auth?.user) return <Container sx={{ py: 6, textAlign: 'center' }}><CircularProgress /></Container>;
  const receivedMode = !isIssuerWorkspace(pathname, auth.user.role);
  // The dashboard selector commits the pharmacy to the URL; ignore transient provider defaults.
  // This fences displayed snapshots only. The backend still owns received collection scope.
  const workspace = params.get('workspace') === 'platform' ? 'platform' : 'internal';
  const pharmacy = params.get('pharmacy_id') ?? params.get('pharmacy') ?? params.get('pharmacyId') ?? 'all';
  return (
    <FinanceTheme>
      <FinanceWorkspace
        // Persona, not base role: only a worker dashboard issues invoices. Owner, organisation and
        // pharmacy-admin dashboards receive them, as in the Expo InvoiceList (owner/organization/admin).
        key={receivedMode ? `received:${auth.user.id}:${getSessionGeneration()}:${pathname}:${workspace}:${pharmacy}` : `issued:${auth.user.id}:${getSessionGeneration()}`}
        receivedMode={receivedMode}
      />
    </FinanceTheme>
  );
}
