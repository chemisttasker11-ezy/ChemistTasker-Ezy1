import { useEffect, useRef, useState } from "react";
import type { SxProps, Theme } from "@mui/material/styles";
import { Box, Button, Container, Stack, Typography } from "@mui/material";
import { ArrowRight, Building2, RefreshCw } from "lucide-react";
import { Link as RouterLink, useParams } from "@/public/navigation";
import { ApiError, getPublicOrganization } from "@chemisttasker/shared-core";
import { useAuth } from "../contexts/AuthContext";
import { setCanonical, setPageMeta, setSocialMeta } from "../utils/seo";

type PublicOrganization = {
  id: number;
  name: string;
  slug: string;
  about?: string | null;
  cover_image_url?: string | null;
};

type Outcome =
  | { kind: "ready"; org: PublicOrganization }
  | { kind: "missing" | "unavailable" | "error" };

type Attempt = { slug: string | undefined; number: number };

const headingStyles: SxProps<Theme> = {
  fontSize: { xs: 32, sm: 40, md: 48 },
  lineHeight: 1.1,
  overflowWrap: "anywhere",
};
const actionStyles: SxProps<Theme> = { minHeight: 44, textAlign: "center" };
const board = "/shifts/public-board";

function isPublicOrganization(data: unknown): data is PublicOrganization {
  if (typeof data !== "object" || data === null) return false;
  const row = data as Record<string, unknown>;
  return typeof row.id === "number" && Number.isSafeInteger(row.id) && row.id > 0
    && typeof row.name === "string" && Boolean(row.name.trim())
    && typeof row.slug === "string" && Boolean(row.slug)
    && (row.about == null || typeof row.about === "string")
    && (row.cover_image_url == null || typeof row.cover_image_url === "string");
}

function OrganisationCover({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <Box component="img" src={src} alt="" decoding="async" onError={() => setFailed(true)}
      sx={{ width: "100%", height: { xs: 120, sm: 175 }, display: "block", objectFit: "cover", bgcolor: "action.hover" }} />
  );
}

export default function PublicOrganizationPage() {
  const { user } = useAuth();
  const { slug } = useParams<{ slug: string }>();
  const [number, setNumber] = useState(0);
  const [result, setResult] = useState<(Attempt & Outcome) | null>(null);
  const current = result?.slug === slug && result?.number === number ? result : null;
  const loading = Boolean(slug) && !current;
  const org = current?.kind === "ready" ? current.org : null;
  const missing = !slug || current?.kind === "missing";
  const unavailable = current?.kind === "unavailable";
  const failed = current?.kind === "error";
  const focusAfterReload = useRef<Attempt | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!slug) return;
    let active = true;
    getPublicOrganization(slug).then((data: unknown) => {
      if (!active) return;
      setResult(isPublicOrganization(data) ? { slug, number, kind: "ready", org: data } : { slug, number, kind: "error" });
    }, (error: unknown) => {
      if (!active) return;
      const status = error instanceof ApiError ? error.status : undefined;
      setResult({
        slug,
        number,
        kind: status === 404 ? "missing" : status === 401 || status === 403 ? "unavailable" : "error",
      });
    });
    // Never display an older route's profile or error after a navigation.
    return () => { active = false; };
  }, [slug, number]);

  useEffect(() => {
    const requested = focusAfterReload.current;
    if (!requested) return;
    if (requested.slug !== slug) {
      focusAfterReload.current = null;
      return;
    }
    if (current && requested.number === current.number) {
      focusAfterReload.current = null;
      // Do not take focus back if the visitor deliberately moved it during the read.
      if (document.activeElement === document.body || document.activeElement === heading.current) {
        heading.current?.focus();
      }
    }
  }, [current, slug]);

  const title = org?.name ?? (loading ? "Pharmacy organisation"
    : missing ? "Organisation profile not found"
    : unavailable ? "This profile isn’t available"
    : "We couldn’t load this profile");

  useEffect(() => {
    const origin = window.location.origin;
    const canonicalSlug = org?.slug ?? slug;
    const url = canonicalSlug ? `${origin}/organization/${encodeURIComponent(canonicalSlug)}` : `${origin}/organization`;
    const summary = org?.about?.replace(/\s+/g, " ").trim();
    const description = summary
      ? `${summary.slice(0, 260)}${summary.length > 260 ? "..." : ""}`
      : org ? `Explore open shifts posted by ${org.name} on ChemistTasker.`
      : "Browse public pharmacy shifts on ChemistTasker.";
    setPageMeta(`${title} | ChemistTasker`, description);
    setCanonical(url);
    setSocialMeta({
      title: `${title} | ChemistTasker`, description, url,
      image: org ? org.cover_image_url || `${origin}/assets/pharmacist-rahul.jpg` : undefined,
      type: org ? "organization" : "website",
    });
  }, [title, org, slug]);

  return (
    <Container component="section" aria-labelledby="organisation-title" maxWidth="md" sx={{ py: { xs: 4, sm: 6, md: 8 } }}>
      <Box sx={{ bgcolor: "background.paper", border: 1, borderColor: "divider", borderRadius: "var(--ct-radius-lg)", overflow: "hidden" }}>
        {org?.cover_image_url && <OrganisationCover key={org.cover_image_url} src={org.cover_image_url} />}
        <Stack spacing={2} sx={{ p: { xs: 2.5, sm: 4, md: 5 }, alignItems: "flex-start" }}>
          <Box aria-hidden="true" sx={{ color: "primary.main", lineHeight: 0 }}>
            <Building2 size={24} strokeWidth={1.75} />
          </Box>
          <Typography id="organisation-title" ref={heading} tabIndex={-1} component="h1" sx={headingStyles}>
            {title}
          </Typography>
          <Typography role={loading ? "status" : undefined} color="text.secondary" sx={{ maxWidth: "56ch", lineHeight: 1.65 }}>
            {org ? "Find public pharmacy shifts from this organisation."
              : loading ? "Loading the organisation profile…"
              : missing ? "This link doesn’t point to an available organisation profile. You can still browse public pharmacy shifts."
              : unavailable ? "You can still browse public pharmacy shifts."
              : "Try again, or browse public pharmacy shifts instead."}
          </Typography>
          {org ? (
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.25} sx={{ width: { xs: "100%", sm: "auto" }, alignItems: { xs: "stretch", sm: "center" } }}>
              <Button variant="contained" component={RouterLink} to={`${board}?organization=${org.id}`}
                endIcon={<ArrowRight size={18} aria-hidden="true" />} sx={actionStyles}>View this organisation’s shifts</Button>
              <Button component={RouterLink} to={user ? "/dashboard" : "/register"} sx={actionStyles}>
                {user ? "Open my dashboard" : "Join ChemistTasker"}
              </Button>
            </Stack>
          ) : !loading && (
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.25} sx={{ width: { xs: "100%", sm: "auto" }, alignItems: { xs: "stretch", sm: "center" } }}>
              {failed && (
                <Button variant="contained" startIcon={<RefreshCw size={18} aria-hidden="true" />} sx={actionStyles} onClick={() => {
                  focusAfterReload.current = { slug, number: number + 1 };
                  heading.current?.focus();
                  setNumber(number + 1);
                }}>Reload profile</Button>
              )}
              <Button variant={failed ? "outlined" : "contained"} component={RouterLink} to={board}
                endIcon={<ArrowRight size={18} aria-hidden="true" />} sx={actionStyles}>Browse public shifts</Button>
            </Stack>
          )}
        </Stack>
      </Box>
      {org?.about?.trim() && (
        <Box component="section" aria-labelledby="organisation-about" sx={{ pt: { xs: 3.5, md: 5 }, maxWidth: "66ch" }}>
          <Typography id="organisation-about" variant="h4" component="h2">About this organisation</Typography>
          <Typography color="text.secondary" sx={{ mt: 1, lineHeight: 1.7, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{org.about}</Typography>
        </Box>
      )}
    </Container>
  );
}
