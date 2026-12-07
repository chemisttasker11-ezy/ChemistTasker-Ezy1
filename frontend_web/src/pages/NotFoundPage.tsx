import { useEffect, useRef } from 'react';
import { Button, Chip, Stack, Typography } from '@mui/material';
import { ArrowRight, Home, Search } from 'lucide-react';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import { hasOrganizationAccess } from '@chemisttasker/shared-core';
import { useAuth } from '../contexts/AuthContext';
import AuthLayout from '../layouts/AuthLayout';
import { resolveDashboardPath } from '../utils/dashboardPath';

const buttonSx = {
  minHeight: 44,
  width: { xs: '100%', sm: 'auto' },
  textTransform: 'none',
  fontWeight: 700,
  '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.dark', outlineOffset: 3 },
};

export default function NotFoundPage({ embedded = false }: { embedded?: boolean }) {
  const { user, isLoading, activeAdminAssignment, activePersona } = useAuth();
  const { pathname } = useLocation();
  const heading = useRef<HTMLHeadingElement>(null);
  const title = 'Page not found | ChemistTasker';
  useEffect(() => {
    if (embedded) return;
    const previousTitle = document.title;
    document.title = title;
    heading.current?.focus({ preventScroll: true });
    return () => {
      if (document.title === title) document.title = previousTitle;
    };
  }, [embedded, pathname]);

  // Only current session state can choose a private destination. In particular,
  // never copy a pharmacy id or a query parameter from the missing URL.
  const roleHome = resolveDashboardPath(user?.role);
  const pharmacyId = activeAdminAssignment?.pharmacy_id;
  const adminHome = activePersona === 'admin' && typeof pharmacyId === 'number' && Number.isSafeInteger(pharmacyId) && pharmacyId > 0
    ? `/dashboard/admin/${pharmacyId}/overview`
    : null;
  const needsMobileCheck = user && ['PHARMACIST', 'OTHER_STAFF', 'EXPLORER'].includes(user.role)
    && !user.is_mobile_verified && !user.mobile_check_skipped;
  const dashboard = !embedded && !isLoading && user
    ? needsMobileCheck ? '/mobile-verify'
      : adminHome ?? (roleHome === '/dashboard' && hasOrganizationAccess(user) ? resolveDashboardPath('ORGANIZATION') : roleHome)
    : null;

  const content = (
    <Stack component={embedded ? 'section' : 'main'} aria-labelledby="missing-page-heading" spacing={2.5}
      sx={{ alignItems: 'flex-start', overflowWrap: 'anywhere' }}>
      <Chip label="404 · Page not found" color="primary" variant="outlined" sx={{
        maxWidth: '100%', minHeight: 32, height: 'auto', fontWeight: 700,
        '& .MuiChip-label': { whiteSpace: 'normal', overflowWrap: 'anywhere', py: 0.5 },
      }} />
      <Typography id="missing-page-heading" ref={heading} tabIndex={embedded ? undefined : -1} component={embedded ? 'h2' : 'h1'}
        variant="h4" sx={{
          textWrap: 'balance', fontSize: 'clamp(1.9rem, 6vw, 3rem)',
          // This static heading is a programmatic announcement, not a tab stop.
          '&:focus': { outline: 'none' },
        }}>
        This page isn’t here.
      </Typography>
      <Typography color="text.secondary" sx={{ maxWidth: '42ch', lineHeight: 1.65 }}>
        The link may have changed or the page is no longer available.
      </Typography>
      {!embedded && isLoading && (
        <Typography role="status" color="text.secondary">Checking your session…</Typography>
      )}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} useFlexGap flexWrap="wrap" sx={{ width: '100%' }}>
        {dashboard && dashboard !== '/dashboard' ? (
          <Button disableRipple component={RouterLink} to={dashboard} variant="contained" endIcon={<ArrowRight size={17} aria-hidden="true" />} sx={buttonSx}>
            {needsMobileCheck ? 'Verify my mobile number'
              : dashboard === '/dashboard/admin-invitations' ? 'View my invitations' : 'Back to my dashboard'}
          </Button>
        ) : (
          <Button disableRipple component={RouterLink} to="/" variant="contained" startIcon={<Home size={17} aria-hidden="true" />} sx={buttonSx}>
            Back to home
          </Button>
        )}
        <Button disableRipple component={RouterLink} to="/shifts/public-board" variant="outlined" startIcon={<Search size={17} aria-hidden="true" />} sx={buttonSx}>
          Find shifts
        </Button>
      </Stack>
    </Stack>
  );

  return <AuthLayout title={title} showTitle={false}>{content}</AuthLayout>;
}
