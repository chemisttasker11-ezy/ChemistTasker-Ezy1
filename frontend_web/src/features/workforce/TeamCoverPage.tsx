import { Alert, Button, Container, Stack, Typography } from '@mui/material';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { resolveDashboardPath } from '../../utils/dashboardPath';
import TeamCover from './TeamCover';

export default function TeamCoverPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const ids = params.getAll('pharmacy_id');
  const valid = ids.length === 1 && /^[1-9]\d*$/.test(ids[0]) && Number.isSafeInteger(Number(ids[0]));
  if (!user) return null;
  return <Container maxWidth="md" sx={{ py: 3 }}><Stack spacing={2}>
    <Button component={Link} to={resolveDashboardPath(user.role)} sx={{ alignSelf: 'flex-start' }}>Return to my dashboard</Button>
    <Typography variant="h4" component="h1">Team cover</Typography>
    {valid ? <TeamCover pharmacyId={Number(ids[0])} /> : <Alert severity="error">Open team cover from your pharmacy roster or a current invitation.</Alert>}
  </Stack></Container>;
}
