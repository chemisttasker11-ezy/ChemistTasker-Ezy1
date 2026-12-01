import { Container, Paper, Typography } from '@mui/material';
import { useSearchParams } from 'react-router-dom';
import AccountDeletionInformation from '../../shared/AccountDeletionInformation';

export default function AccountDeletionPage() {
  const [params] = useSearchParams();
  return <Container maxWidth="md" sx={{ my: 8 }}>
    <Paper elevation={3} sx={{ p: { xs: 2, sm: 5 }, borderRadius: 4 }}>
      <Typography variant="h3" component="h1">Pause or delete your account</Typography>
      <AccountDeletionInformation accountState={params.get('account_state')} deletionDueAt={params.get('deletion_due_at')} cleanupPending={params.get('cleanup_pending') === 'true'} />
    </Paper>
  </Container>;
}
