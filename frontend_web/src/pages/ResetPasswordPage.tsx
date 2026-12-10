import React, { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  TextField,
  Button,
  Alert,
  CircularProgress,
  InputAdornment,
  IconButton,
} from '@mui/material';
import { Visibility, VisibilityOff } from '@mui/icons-material';
import AuthLayout from '../layouts/AuthLayout'; // Import the new layout
import { passwordResetConfirm } from '@chemisttasker/shared-core';
import { setRobotsMeta } from '../utils/seo';
import { useAuth } from '../contexts/AuthContext';
import { API_BASE_URL } from '../constants/api';
import { PasswordResetLinkGate, passwordResetLinkRejected } from '../../landing_next/shared/PasswordResetLinkGate';

export default function ResetPasswordPage() {
  useEffect(() => {
    setRobotsMeta('noindex,follow');
    return () => setRobotsMeta();
  }, []);

  const { uid, token } = useParams<{ uid: string; token: string }>();
  return (
    <AuthLayout title="Set a New Password">
      <meta name="referrer" content="no-referrer" />
      <PasswordResetLinkGate uid={uid} token={token} baseUrl={API_BASE_URL}>
        {(pair, linkNoLongerValid) => <ResetPasswordForm {...pair} linkNoLongerValid={linkNoLongerValid} />}
      </PasswordResetLinkGate>
    </AuthLayout>
  );
}

function ResetPasswordForm({ uid, token, linkNoLongerValid }: {
  uid: string; token: string; linkNoLongerValid: () => void;
}) {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const submitting = useRef(false);
  const current = useRef(true);
  useEffect(() => {
    current.current = true;
    return () => { current.current = false; };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting.current) return;
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    submitting.current = true;
    setLoading(true);
    setError('');
    try {
      await passwordResetConfirm({
        uid,
        token,
        new_password1: newPassword,
        new_password2: confirmPassword,
      });
      if (!current.current) return;
      void logout();
      navigate('/login');
    } catch (failure) {
      if (!current.current) return;
      if (passwordResetLinkRejected(failure)) linkNoLongerValid();
      else setError('We couldn’t confirm the password update.');
    } finally {
      submitting.current = false;
      if (current.current) setLoading(false);
    }
  };

  return (
    <>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      <form onSubmit={handleSubmit}>
        <TextField fullWidth margin="normal" label="New Password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} InputProps={{ endAdornment: ( <InputAdornment position="end"> <IconButton type="button" aria-label={showPassword ? 'Hide new password' : 'Show new password'} onClick={() => setShowPassword((show) => !show)} edge="end"> {showPassword ? <VisibilityOff /> : <Visibility />} </IconButton> </InputAdornment> ), }} />
        <TextField fullWidth margin="normal" label="Confirm New Password" type={showConfirmPassword ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} InputProps={{ endAdornment: ( <InputAdornment position="end"> <IconButton type="button" aria-label={showConfirmPassword ? 'Hide confirmation password' : 'Show confirmation password'} onClick={() => setShowConfirmPassword((show) => !show)} edge="end"> {showConfirmPassword ? <VisibilityOff /> : <Visibility />} </IconButton> </InputAdornment> ), }} />
        <Button fullWidth type="submit" variant="contained" disabled={loading} sx={{ mt: 2, py: 1.5, backgroundColor: '#00a99d', '&:hover': {backgroundColor: '#00877d'} }}>
          {loading ? <CircularProgress size={24} color="inherit" /> : 'Reset Password'}
        </Button>
      </form>
      {error === 'We couldn’t confirm the password update.' && (
        <Button variant="outlined" fullWidth href="/login" referrerPolicy="no-referrer" sx={{ mt: 2, minHeight: 44 }}>Go to sign-in</Button>
      )}
    </>
  );
}
