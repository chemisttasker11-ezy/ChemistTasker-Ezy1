import { useNavigate, useParams } from '@/public/navigation';
import { useAuth } from '../../contexts/AuthContext';
import { API_BASE_URL } from '../../constants/api';
import AuthLayout from '../../layouts/AuthLayout';
import RefereeRequest from '../../../shared/referees/RefereeRequest';
import { decodeRefereeRouteToken } from '../../../shared/referees/routeToken';

export default function RefereeQuestionnairePage() {
  const { token } = useParams<{ token: string }>();
  const { user, isLoading, logout } = useAuth();
  const navigate = useNavigate();
  return <AuthLayout title="Reference questionnaire">
    <RefereeRequest token={decodeRefereeRouteToken(token)} mode="questionnaire" baseUrl={API_BASE_URL} accountId={user?.id} accountEmail={user?.email}
      authLoading={isLoading} publicUnavailableRecovery navigate={navigate} signOut={logout} />
  </AuthLayout>;
}
