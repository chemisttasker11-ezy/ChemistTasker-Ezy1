import React, { useEffect, useState } from "react";
import { TextField, Button, Alert, Box, CircularProgress, Typography } from "@mui/material";
import { ArrowBack } from '@mui/icons-material';
import { Link as RouterLink, useLocation } from '@/public/navigation';
import { authStepHref } from '@/public/auth-continuation';
import { API_BASE_URL } from '../constants/api';
import { browserRequestPasswordReset } from '@chemisttasker/shared-core';
import AuthLayout from "../layouts/AuthLayout"; // Import the new layout
import { setRobotsMeta } from "../utils/seo";

export default function PasswordResetRequestPage() {
  const { search } = useLocation();
  useEffect(() => {
    setRobotsMeta("noindex,follow");
    return () => setRobotsMeta();
  }, []);

  // --- All logic is unchanged ---
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setMessage("");
    try {
      await browserRequestPasswordReset({ baseUrl: API_BASE_URL }, email);
      setMessage("If this email is registered, check your inbox or junk folder for a reset link.");
    } catch (err) {
      setError("We couldn’t request a reset link. Try again in a moment.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout title="Reset your password">
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        Enter the email address you use to sign in.
      </Typography>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {message && <Alert severity="success" role="status" sx={{ mb: 2 }}>{message}</Alert>}
      <form onSubmit={handleSubmit}>
        <TextField fullWidth margin="normal" label="Email" type="email" value={email} autoComplete="email" onChange={e => setEmail(e.target.value)} required />
        <Button fullWidth type="submit" variant="contained" disabled={loading} sx={{ mt: 2, py: 1.5, backgroundColor: '#421CAD', '&:hover': {backgroundColor: '#00877d'} }}>
          {loading ? <CircularProgress size={24} color="inherit"/> : "Send Reset Link"}
        </Button>
      </form>
      <Box sx={{ mt: 2.5, textAlign: "center" }}>
        <Button component={RouterLink} to={authStepHref("/login", search)} startIcon={<ArrowBack />}
          sx={{ minHeight: 44, px: 2, textTransform: "none", color: "#421CAD" }}>
          Back to sign in
        </Button>
      </Box>
    </AuthLayout>
  );
}
