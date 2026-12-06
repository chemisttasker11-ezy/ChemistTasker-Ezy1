import { Box, Container, Paper, Toolbar } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { Navigate } from "react-router-dom";
import PharmacyPage from "../dashboard/sidebar/PharmacyPage";
import { ownerSetupPaths } from "../../utils/ownerSetup";
import OwnerSetupReadBoundary from "./OwnerSetupReadBoundary";
import logoBanner from "../../assets/clipsnap-edit-6-1-2026.png";

export default function OwnerSetupPharmaciesPage() {
  return (
    <Box sx={{ minHeight: "100vh", bgcolor: "#F4F7FB" }}>
      <Box
        component="header"
        sx={{
          position: "sticky",
          top: 0,
          zIndex: 1100,
          bgcolor: alpha("#FFFFFF", 0.96),
          backdropFilter: "blur(10px)",
          borderBottom: "1px solid #E5EAF3",
        }}
      >
        <Container maxWidth="xl">
          <Toolbar disableGutters sx={{ minHeight: { xs: 64, md: 72 } }}>
            <Box component="a" href="/" sx={{ display: "inline-flex", alignItems: "center" }}>
              <Box
                component="img"
                src={logoBanner}
                alt="ChemistTaskerRx Logo"
                sx={{ height: { xs: 42, md: 50 }, width: "auto", display: "block" }}
              />
            </Box>
          </Toolbar>
        </Container>
      </Box>
      <OwnerSetupReadBoundary subject="pharmacy setup">
        {(status) => {
          if (!status.onboardingComplete) {
            return <Navigate to={ownerSetupPaths.onboarding} replace />;
          }
          if (status.pharmaciesCount > 0) {
            return <Navigate to="/dashboard/owner/overview" replace />;
          }
          return (
            <Paper elevation={0} sx={{ bgcolor: "transparent", py: { xs: 2, md: 3 } }}>
              <PharmacyPage
                standalone
                onNeedsOnboardingPath={ownerSetupPaths.onboarding}
                onCompletePath="/dashboard/owner/overview"
                targetPharmacyCount={status.numberOfPharmacies}
              />
            </Paper>
          );
        }}
      </OwnerSetupReadBoundary>
    </Box>
  );
}
