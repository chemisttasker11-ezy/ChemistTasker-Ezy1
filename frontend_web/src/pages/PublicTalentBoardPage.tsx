import { useCallback, useEffect, useState } from "react";
import { Link as RouterLink } from "react-router-dom";
import {
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Button,
  Typography,
} from "@mui/material";
import AuthLayout from "../layouts/AuthLayout";
import PublicLogoTopBar from "../components/PublicLogoTopBar";
import TalentBoard from "./dashboard/sidebar/TalentBoard";
import { setCanonical, setPageMeta, setSocialMeta } from "../utils/seo";

export default function PublicTalentBoardPage() {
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
    const image = `${origin}/images/ChatGPT Image Jan 18, 2026, 08_14_43 PM.png`;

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
    <>
      <PublicLogoTopBar />
      <AuthLayout title="Find Talent" maxWidth={false} noCard showTitle={false}>
        <TalentBoard
          publicMode
          onRequireLogin={openLoginDialog}
        />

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
    </>
  );
}
