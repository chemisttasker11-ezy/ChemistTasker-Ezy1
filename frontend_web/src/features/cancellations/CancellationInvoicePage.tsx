import { Alert, Button, Container } from '@mui/material';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { getSessionGeneration } from '../../../landing_next/shared/browser-session';
import FinanceWorkspace from '../../pages/finance/FinanceWorkspace';
import FinanceTheme from '../../pages/finance/FinanceTheme';
import { cancellationBoardPath, cancellationFilters, positiveId } from './links';

/** Reuse the canonical finance workspace; its service verifies current invoice authority. */
export default function CancellationInvoicePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const casesPath = cancellationBoardPath({ pharmacy_id: cancellationFilters(params)?.pharmacy_id });
  const ids = params.getAll('invoice');
  const workspaces = params.getAll('workspace');
  const workspace = workspaces.length === 0 ? 'issued' : workspaces[0];
  if (!user) return <Container sx={{ py: 3 }}><Alert severity="info">Sign in to review this cancellation invoice.</Alert></Container>;
  if (ids.length !== 1 || !/^[1-9]\d*$/.test(ids[0]) || !positiveId(Number(ids[0])) || workspaces.length > 1 || !['issued', 'received'].includes(workspace)) return <Container sx={{ py: 3 }}><Alert severity="error">Choose a valid cancellation invoice.</Alert><Button component={Link} to={casesPath}>Review my cases</Button></Container>;
  return <FinanceTheme>
    <FinanceWorkspace key={`${user.id}:${getSessionGeneration()}:${ids[0]}:${workspace}`} receivedMode={workspace === 'received'}
      linkedInvoiceExit={{
        label: 'Return to cancellation cases',
        onExit: () => navigate(casesPath, { replace: true }),
        navigation: <Container sx={{ pt: 2 }}><Button sx={{ minHeight: 44 }} component={Link} to={casesPath}>Return to cancellation cases</Button></Container>,
      }} />
  </FinanceTheme>;
}
