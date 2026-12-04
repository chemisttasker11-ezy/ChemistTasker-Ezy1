import { API_BASE_URL } from "../constants/api";
import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { Container, Paper, Typography } from "@mui/material";
import LegalDocumentBody from "@chemisttasker/shared-ui/LegalDocumentBody";
import PublicLogoTopBar from "../components/PublicLogoTopBar";
import { setCanonical, setPageMeta, setSocialMeta } from "../utils/seo";

export default function TermsOfServicePage() {
  const [params] = useSearchParams();
  useEffect(() => {
    const title = "Terms of Service | ChemistTasker";
    const description = "Read the ChemistTasker terms of service.";
    const url = `${window.location.origin}/terms-of-service`;
    setPageMeta(title, description);
    setCanonical(url);
    setSocialMeta({ title, description, url, type: "website" });
  }, []);
  return <><PublicLogoTopBar /><Container maxWidth="md" sx={{ mt: 8, mb: 8 }}>
    <Paper elevation={3} sx={{ p: { xs: 2, sm: 5 }, borderRadius: 4 }}>
      <Typography variant="h3" component="h1" gutterBottom align="center">Terms of Service</Typography>
      <LegalDocumentBody requestedVersion={params.get("version")} baseUrl={API_BASE_URL} documentKey="terms-of-service" />
    </Paper>
  </Container></>;
}
