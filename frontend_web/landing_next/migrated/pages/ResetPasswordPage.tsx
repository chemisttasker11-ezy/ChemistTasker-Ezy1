import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from '@/public/navigation';
import {
  TextField,
  Button,
  Alert,
  Box,
  CircularProgress,
  InputAdornment,
  IconButton,
  Stack,
  Typography,
} from '@mui/material';
import { Visibility, VisibilityOff } from '@mui/icons-material';
import AuthLayout from '../layouts/AuthLayout';
import { passwordResetConfirm } from '@chemisttasker/shared-core';
import { setRobotsMeta } from '../utils/seo';
import { useAuth } from '../contexts/AuthContext';

export default function ResetPasswordPage() {
  useEffect(() => {
    setRobotsMeta('noindex,follow');
    return () => setRobotsMeta();
  }, []);

  const { uid, token } = useParams<{ uid: string; token: string }>();
  const navigate       = useNavigate();
  const { logout } = useAuth();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState<'mismatch' | 'reset' | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setError('mismatch');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await passwordResetConfirm({
        uid: uid ?? '',
        token: token ?? '',
        new_password1: newPassword,
        new_password2: confirmPassword,
      });
      logout();
      navigate('/login');
    } catch {
      setError('reset');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout title="Set a New Password">
      <Typography color="text.secondary" sx={{ mb: 3, lineHeight: 1.6 }}>
        Choose a password you don’t use for any other account.
      </Typography>
      <Box component="form" onSubmit={handleSubmit}>
        <Stack spacing={2}>
          <TextField
            id="reset-new-password"
            fullWidth
            label="New Password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={newPassword}
            onChange={e => setNewPassword(e.target.value)}
            slotProps={{ input: { endAdornment: (
              <PasswordVisibility
                shown={showPassword}
                field="new password"
                inputId="reset-new-password"
                toggle={() => setShowPassword(show => !show)}
              />
            ) } }}
          />
          <TextField
            id="reset-confirm-password"
            fullWidth
            label="Confirm New Password"
            type={showConfirmPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={e => setConfirmPassword(e.target.value)}
            error={error === 'mismatch'}
            helperText={error === 'mismatch' ? 'Passwords do not match.' : undefined}
            slotProps={{
              formHelperText: error === 'mismatch' ? { role: 'alert' } : undefined,
              input: { endAdornment: (
                <PasswordVisibility
                  shown={showConfirmPassword}
                  field="confirmation password"
                  inputId="reset-confirm-password"
                  toggle={() => setShowConfirmPassword(show => !show)}
                />
              ) },
            }}
          />
          {error === 'reset' && (
            <Alert severity="error">
              We couldn’t reset your password. The link may be invalid or expired.
            </Alert>
          )}
          <Button fullWidth type="submit" variant="contained" disabled={loading} sx={{ minHeight: 44 }}>
            {loading ? <CircularProgress size={24} color="inherit" /> : 'Reset Password'}
          </Button>
        </Stack>
      </Box>
      {error === 'reset' && (
        <Button variant="outlined" fullWidth href="/password-reset" referrerPolicy="no-referrer" sx={{ mt: 2, minHeight: 44 }}>
          Request a new reset link
        </Button>
      )}
    </AuthLayout>
  );
}

function PasswordVisibility({ shown, field, inputId, toggle }: {
  shown: boolean;
  field: string;
  inputId: string;
  toggle: () => void;
}) {
  return (
    <InputAdornment position="end">
      <IconButton
        type="button"
        onClick={toggle}
        edge="end"
        aria-label={`${shown ? 'Hide' : 'Show'} ${field}`}
        aria-controls={inputId}
        sx={{
          minWidth: 44,
          minHeight: 44,
          color: 'text.secondary',
          '&.Mui-focusVisible': { outline: '3px solid #008994', outlineOffset: -4 },
        }}
      >
        {shown ? <VisibilityOff /> : <Visibility />}
      </IconButton>
    </InputAdornment>
  );
}
