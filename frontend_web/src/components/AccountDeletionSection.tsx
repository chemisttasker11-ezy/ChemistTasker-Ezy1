import { useNavigate } from 'react-router-dom';
import { Stack } from '@mui/material';
import LegalAgreementsPanel from './LegalAgreementsPanel';
import AccountLifecyclePanel from '../../shared/AccountLifecyclePanel';
import { useAuth } from '../contexts/AuthContext';
import { browserSessionIsSignedOut } from '@chemisttasker/shared-core';

export default function AccountDeletionSection() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  return <Stack spacing={3}>
    {user?.id != null && <LegalAgreementsPanel key={user.id} accountId={user.id} />}
    <AccountLifecyclePanel accountId={user?.id}
      onCancellations={() => navigate('/dashboard/booking-cancellations')}
      onSignedOut={async notice => {
        await logout();
        if (!browserSessionIsSignedOut()) return;
        const params = new URLSearchParams({ account_state: notice.state });
        if (notice.deletion_due_at) params.set('deletion_due_at', notice.deletion_due_at);
        if (notice.cleanup_pending) params.set('cleanup_pending', 'true');
        navigate(`/account-deletion?${params}`, { replace: true });
      }} />
  </Stack>;
}
