import { Container, Typography } from '@mui/material';
import LegalAgreementsPanel from '../components/LegalAgreementsPanel';
import { useAuth } from '../contexts/AuthContext';

export default function LegalAgreementsPage() {
  const { user } = useAuth();
  if (user?.id == null) return null;
  return <Container maxWidth="sm" sx={{ py: { xs: 2, sm: 4 } }}>
    <Typography component="h1" variant="h4" sx={{ mb: 2 }}>Legal agreements</Typography>
    <LegalAgreementsPanel key={user.id} accountId={user.id} />
  </Container>;
}
