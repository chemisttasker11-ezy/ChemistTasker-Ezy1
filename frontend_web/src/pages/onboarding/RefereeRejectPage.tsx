import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { API_BASE_URL } from '../../constants/api';
import AuthLayout from '../../layouts/AuthLayout';
import RefereeRequest from '../../../landing_next/shared/referees/RefereeRequest';

export default function RefereeRejectPage() {
  const { token } = useParams<{ token: string }>();
  const { user, isLoading, logout } = useAuth();
  const navigate = useNavigate();
  return <AuthLayout decorativeTitle title="Reference request">
    <RefereeRequest token={token} mode="decline" baseUrl={API_BASE_URL} accountId={user?.id} accountEmail={user?.email}
      authLoading={isLoading} navigate={navigate} signOut={logout} />
  </AuthLayout>;
}
