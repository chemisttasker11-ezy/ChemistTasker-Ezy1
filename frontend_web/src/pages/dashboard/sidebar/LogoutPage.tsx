// LogoutPage.tsx

import React from 'react';
import { Typography } from '@mui/material';
import { useAuth } from '../../../contexts/AuthContext';

export default function LogoutPage() {
  const { logout } = useAuth();

  React.useEffect(() => {
    let active = true;
    // The canonical operation fences local auth immediately and waits for
    // revocation (or durable offline retry). Only then leave this route.
    void logout().then(done => { if (active && done) window.location.replace('/login'); });
    return () => { active = false; };
  }, [logout]);

  return <Typography role="status">Logging out…</Typography>;
}
