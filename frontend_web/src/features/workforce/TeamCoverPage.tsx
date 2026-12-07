import { Button, Container } from '@mui/material';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { resolveDashboardPath } from '../../utils/dashboardPath';
import { ColorModeProvider } from '../../theme/sleekTheme';
import DashboardContentState from '../../components/dashboard/DashboardContentState';
import PageHeader from '../../components/ui/PageHeader';
import TeamCover from './TeamCover';

export default function TeamCoverPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const ids = params.getAll('pharmacy_id');
  const valid = ids.length === 1 && /^[1-9]\d*$/.test(ids[0]) && Number.isSafeInteger(Number(ids[0]));
  if (!user) return null;
  const dashboard = resolveDashboardPath(user.role);
  return <ColorModeProvider>
    <Container component="main" maxWidth="md" sx={{ py: { xs: 3, md: 5 } }}>
      <PageHeader title="Team cover" subtitle="Review current requests from your pharmacy team."
        actions={<Button component={Link} to={dashboard} sx={{ minHeight: 44 }}>Return to my dashboard</Button>} />
      {valid
        ? <TeamCover pharmacyId={Number(ids[0])} title="Cover requests" />
        : <DashboardContentState kind="error" title="Team cover link is unavailable"
          description="Open team cover from your pharmacy roster or a current invitation."
          actionLabel="Open dashboard" onAction={() => navigate(dashboard)} />}
    </Container>
  </ColorModeProvider>;
}
