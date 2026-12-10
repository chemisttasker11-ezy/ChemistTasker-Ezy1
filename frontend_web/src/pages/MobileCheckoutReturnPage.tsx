import { useEffect } from 'react';
import { Alert, Box, Button, Container, Paper, Stack, Typography } from '@mui/material';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { hasOrganizationAccess } from '@chemisttasker/shared-core';
import { useAuth } from '../contexts/AuthContext';
import { validReferralToken } from '../features/cancellations/links';
import { resolveDashboardPath } from '../utils/dashboardPath';

const readOne = (params: URLSearchParams, name: string) => {
  const values = params.getAll(name);
  return values.length === 1 ? values[0] : '';
};

const positiveId = (value: string) => /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));
const checkoutStates = ['success', 'cancel', 'seat_success', 'seat_cancel'];

// Match the fixed destinations produced by billing/checkout_context.py,
// billing/checkout_urls.py, posting purchases, and the replacement referral.
function appReturn(params: URLSearchParams) {
  const path = readOne(params, 'path').replace(/^\//, '');
  const query = new URLSearchParams();
  const shift = /^(?:owner|organization)\/shifts\/([1-9]\d*)$/.exec(path);
  const adminPost = /^admin\/([1-9]\d*)\/post-shift$/.exec(path);

  if ((shift && positiveId(shift[1])) || path === 'admin/shifts') {
    const state = readOne(params, 'payment');
    if (state !== 'success' && state !== 'cancel') return null;
    query.set('payment', state);
  } else if (path === 'owner/subscription-seats' || path === 'organization/profile') {
    const state = readOne(params, 'checkout');
    if (!checkoutStates.includes(state)) return null;
    query.set('checkout', state);
    if (path === 'organization/profile') {
      if (readOne(params, 'billing') !== '1') return null;
      query.set('billing', '1');
    }
  } else if (adminPost || path === 'owner/post-shift' || path === 'organization/post-shift') {
    const purchaseId = readOne(params, 'posting_purchase_id');
    const pharmacy = readOne(params, 'pharmacy_id');
    const state = readOne(params, 'posting_checkout');
    if (!positiveId(purchaseId) || !positiveId(pharmacy) || (adminPost && adminPost[1] !== pharmacy)
      || (state !== 'returned' && state !== 'cancelled')) return null;
    query.set('posting_purchase_id', purchaseId);
    query.set('pharmacy_id', pharmacy);
    query.set('posting_checkout', state);
  } else if (path === 'booking-cancellations/referral') {
    const token = readOne(params, 'token');
    if (!validReferralToken(token)) return null;
    query.set('token', token);
  } else {
    return null;
  }
  return `frontendmobile://${path}?${query}`;
}

export default function MobileCheckoutReturnPage() {
  const [params] = useSearchParams();
  const { user, isLoading, activeAdminAssignment, activePersona } = useAuth();
  const deepLink = appReturn(params);
  const isCheckoutReturn = ['payment', 'checkout', 'posting_checkout', 'posting_purchase_id'].some(key => params.has(key));
  const pharmacyId = activeAdminAssignment?.pharmacy_id;
  const roleHome = resolveDashboardPath(user?.role);
  const adminHome = activePersona === 'admin' && typeof pharmacyId === 'number' && Number.isSafeInteger(pharmacyId) && pharmacyId > 0
    ? `/dashboard/admin/${pharmacyId}/overview`
    : null;
  const dashboard = user
    ? adminHome ?? (roleHome === '/dashboard' && hasOrganizationAccess(user) ? resolveDashboardPath('ORGANIZATION') : roleHome)
    : null;
  const webDestination = dashboard && dashboard !== '/dashboard' ? dashboard : '/login';

  useEffect(() => {
    if (deepLink) window.location.href = deepLink;
  }, [deepLink]);

  return (
    <Container component="main" maxWidth="sm" sx={{ py: { xs: 5, md: 8 } }}>
      <Paper sx={{ p: { xs: 3, md: 4 }, borderRadius: 4 }}>
        <Stack spacing={2} sx={{ overflowWrap: 'anywhere' }}>
          <Typography component="h1" variant="h4" fontWeight={800}>
            {deepLink ? 'Returning to the app' : 'This return link isn’t available'}
          </Typography>
          <Typography color="text.secondary">
            {deepLink
              ? 'If the app didn’t open automatically, try opening it again or continue on the web.'
              : 'Continue on the web to find your workspace.'}
          </Typography>
          {isCheckoutReturn && (
            <Alert severity="info" role="status">
              This page does not confirm your payment. Check the app or your web dashboard before paying again.
            </Alert>
          )}
          <Box>
            <Stack direction={{ xs: 'column', sm: 'row' }} useFlexGap spacing={1.25} flexWrap="wrap">
              {deepLink && <Button variant="contained" href={deepLink} sx={{ minHeight: 44 }}>
                Open ChemistTasker
              </Button>}
              {!isLoading && (
                <Button variant={deepLink ? 'outlined' : 'contained'} component={RouterLink} to={webDestination} sx={{ minHeight: 44 }}>
                  {webDestination === '/login' ? 'Sign in to ChemistTasker' : 'Go to my dashboard'}
                </Button>
              )}
            </Stack>
          </Box>
        </Stack>
      </Paper>
    </Container>
  );
}
