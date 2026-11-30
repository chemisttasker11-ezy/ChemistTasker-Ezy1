import { useCallback, useEffect, useState } from "react";
import { Link as RouterLink } from "@/public/navigation";
import {
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Alert,
  Box,
  Button,
  Stack,
  Typography,
} from "@mui/material";
import AuthLayout from "../layouts/AuthLayout";
import {useAuth} from "../contexts/AuthContext";
import TalentBoard from "./dashboard/sidebar/TalentBoard";
import { setCanonical, setPageMeta, setSocialMeta } from "../utils/seo";

export default function PublicTalentBoardPage() {
  const {user}=useAuth();
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
  const [publicReturnPath, setPublicReturnPath] = useState('/talent/public-board');
  useEffect(() => {
    // Preserve the published QR code reference across sign-in and registration.
    setPublicReturnPath(window.location.pathname + window.location.search);
  }, []);
  const [loginReason, setLoginReason] = useState<"like" | "calendar" | "booking" | null>(null);

  useEffect(() => {
    const title = "Find Talent | ChemistTasker";
    const description = "Browse pharmacist and pharmacy staff talent profiles on ChemistTasker.";
    const origin = window.location.origin;
    const canonicalUrl = `${origin}/talent/public-board`;
    const image = `${origin}/assets/pharmacist-mina.jpg`;

    setPageMeta(title, description);
    setCanonical(canonicalUrl);
    setSocialMeta({
      title,
      description,
      url: canonicalUrl,
      image,
      type: "website",
    });
  }, []);

  const openLoginDialog = useCallback((reason?: "like" | "calendar" | "booking") => {
    setLoginReason(reason || null);
    setLoginDialogOpen(true);
  }, []);

  const closeLoginDialog = useCallback(() => {
    setLoginDialogOpen(false);
    setLoginReason(null);
  }, []);

  const dialogTitle =
    loginReason === "like"
      ? "Log in to save talent"
      : loginReason === "calendar" || loginReason === "booking"
        ? "Log in to view availability"
        : "Log in to continue";

  const dialogMessage =
    loginReason === "like"
      ? "Sign in to save cards privately and find them again from your saved cards filter."
      : loginReason === "calendar" || loginReason === "booking"
        ? "You need an account to view candidate availability and request bookings."
        : "You need an account to contact talent, view profiles, or save preferences.";

  return (
    <AuthLayout title="Find Talent" maxWidth={false} noCard showTitle={false}>
      <Box sx={{ py: { xs: 1, md: 2.5 } }}>
        <Box
          sx={{
            mb: 3,
            p: { xs: 2, md: 3 },
            border: '1px solid #E0E7F1',
            borderRadius: '14px',
            bgcolor: '#FFFFFF',
            boxShadow: 'none',
          }}
        >
          <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ xs: 'flex-start', sm: 'center' }} spacing={1.5}>
            <Box>
              <Typography sx={{ fontWeight: 850, fontSize: 17, color: '#06123A' }}>
                Browse before you connect
              </Typography>
              <Typography sx={{ mt: .4, color: '#445474', fontSize: 14, lineHeight: 1.55 }}>
                Compare published roles, skills and locations. Sign in when you are ready to connect.
              </Typography>
            </Box>
            {!user && (
              <Stack direction="row" spacing={1}>
                <Button component={RouterLink} to={`/register?next=${encodeURIComponent(publicReturnPath)}`} variant="outlined">Create account</Button>
                <Button component={RouterLink} to={`/login?next=${encodeURIComponent(publicReturnPath)}`} variant="contained">Log in</Button>
              </Stack>
            )}
          </Stack>
        </Box>
        <TalentBoard
          publicMode={!user}
          publicPresentation
          onRequireLogin={openLoginDialog}
        />
      </Box>

        <Dialog open={loginDialogOpen} onClose={closeLoginDialog}>
          <DialogTitle>{dialogTitle}</DialogTitle>
          <DialogContent dividers>
            <Typography variant="body2" color="text.secondary">
              {dialogMessage}
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={closeLoginDialog}>Cancel</Button>
            <Button component={RouterLink} to={`/register?next=${encodeURIComponent(publicReturnPath)}`} variant="outlined">
              Create account
            </Button>
            <Button component={RouterLink} to={`/login?next=${encodeURIComponent(publicReturnPath)}`} variant="contained">
              Log in
            </Button>
          </DialogActions>
        </Dialog>
      </AuthLayout>
  );
}
