import { Box, Container, Paper, Toolbar } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { Navigate } from "react-router-dom";
import OwnerOnboarding from "../onboarding/OwnerOnboarding";
import { ownerSetupPaths } from "../../utils/ownerSetup";
import OwnerSetupReadBoundary from "./OwnerSetupReadBoundary";
import logoBanner from "../../assets/clipsnap-edit-6-1-2026.png";

export default function OwnerSetupOnboardingPage() {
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
      <OwnerSetupReadBoundary subject="owner setup">
        {(status) => {
          if (!status.nextPath) {
            return <Navigate to="/dashboard/owner/overview" replace />;
          }
          if (status.nextPath !== ownerSetupPaths.onboarding) {
            return <Navigate to={status.nextPath} replace />;
          }
          return (
            <Paper elevation={0} sx={{ bgcolor: "transparent", py: { xs: 2, md: 3 } }}>
              <OwnerOnboarding standalone onSuccessPath={ownerSetupPaths.pharmacies} />
            </Paper>
          );
        }}
      </OwnerSetupReadBoundary>
    </Box>
  );
}
