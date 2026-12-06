import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams, useNavigate, Link as RouterLink } from 'react-router-dom';
import {
  Container,
  Typography,
  Card,
  CardContent,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
} from '@mui/material';
import { useAuth } from '../contexts/AuthContext';
import dayjs from 'dayjs';
import { getViewSharedShift, resolveSharedShiftDestination, sharedShiftDestinationPath, sharedShiftManagementContext, sharedShiftReadRecovery, Shift } from '@chemisttasker/shared-core';
import AuthLayout from '../layouts/AuthLayout';
import { setCanonical, setJsonLd, setPageMeta, setSocialMeta, setRobotsMeta } from '../utils/seo';
import ShiftsBoard from './dashboard/sidebar/ShiftsBoard';

type LinkLoadError = ReturnType<typeof sharedShiftReadRecovery>;

const errorCopy: Record<LinkLoadError, { title: string; message: string }> = {
  'sign-in': { title: 'Sign in to check access', message: 'We’ll check whether your account can open this shift.' },
  unavailable: { title: 'This shared shift is unavailable', message: 'This link may have expired, or the shift may not be available to you.' },
  temporary: { title: 'We couldn’t load this shared shift', message: 'Try again in a moment, or explore other shifts.' },
};
const recoveryActionSx = { mt: 2, minHeight: 44 } as const;

const formatClockTime = (value?: string | null) => {
  if (!value) return '';
  const [hourPart = '0', minutePart = '00'] = value.split(':');
  let hour = Number(hourPart);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12;
  if (hour === 0) hour = 12;
  const minutes = minutePart.padStart(2, '0');
  return `${hour}:${minutes} ${suffix}`;
};

const SharedShiftLandingPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  // FIX: Only destructure the 'user' property, as 'loading' is not available.
  const { user } = useAuth();

  const [shift, setShift] = useState<Shift | null>(null);
  const [loading, setLoading] = useState(true); // This is for the local API call loading state
  const [error, setError] = useState<LinkLoadError | null>(null);
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
  const [loadedScope, setLoadedScope] = useState('');
  const requestGeneration = useRef(0);

  const token = searchParams.get('token');
  const referralCode = searchParams.get('referral_code');
  const referralEventId = searchParams.get('referral_event_id');
  const requestScope = `${token || ''}:${user?.id || ''}:${user?.role || ''}`;
  const returnTo = `/shifts/link?${searchParams.toString()}`;
  const loginTo = `/login?next=${encodeURIComponent(returnTo)}`;
  const registerTo = (() => {
    const params = new URLSearchParams({ next: returnTo });
    if (referralCode) params.set('referral_code', referralCode);
    if (referralEventId) {
      params.set('referral_event_id', referralEventId);
    }
    if (shift?.id) {
      params.set('referral_shift_id', String(shift.id));
    }
    return `/register?${params.toString()}`;
  })();

  const mapSharedShift = useCallback((raw: any): Shift => {
    const pharmacy = raw.pharmacy_detail || raw.pharmacyDetail || {};
    const slots = (raw.slots || []).map((slot: any) => ({
      ...slot,
      id: slot.id,
      date: slot.date ?? slot.slot_date ?? slot.slotDate,
      startTime: slot.start_time ?? slot.startTime ?? '',
      endTime: slot.end_time ?? slot.endTime ?? '',
      startHour: slot.start_hour ?? slot.startHour,
      rate: slot.rate,
    }));
    return {
      ...raw,
      roleLabel: raw.role_label ?? raw.roleLabel ?? raw.role_needed ?? raw.roleNeeded,
      roleNeeded: raw.role_needed ?? raw.roleNeeded,
      employmentType: raw.employment_type ?? raw.employmentType,
      rateType: raw.rate_type ?? raw.rateType,
      minHourlyRate: raw.min_hourly_rate ?? raw.minHourlyRate,
      maxHourlyRate: raw.max_hourly_rate ?? raw.maxHourlyRate,
      minAnnualSalary: raw.min_annual_salary ?? raw.minAnnualSalary,
      maxAnnualSalary: raw.max_annual_salary ?? raw.maxAnnualSalary,
      fixedRate: raw.fixed_rate ?? raw.fixedRate,
      superPercent: raw.super_percent ?? raw.superPercent,
      paymentPreference: raw.payment_preference ?? raw.paymentPreference,
      postAnonymously: raw.post_anonymously ?? raw.postAnonymously,
      slots,
      flexibleTiming: raw.flexible_timing ?? raw.flexibleTiming,
      singleUserOnly: raw.single_user_only ?? raw.singleUserOnly,
      workloadTags: raw.workload_tags ?? raw.workloadTags ?? [],
      mustHave: raw.must_have ?? raw.mustHave ?? [],
      niceToHave: raw.nice_to_have ?? raw.niceToHave ?? [],
      hasTravel: raw.has_travel ?? raw.hasTravel ?? false,
      hasAccommodation: raw.has_accommodation ?? raw.hasAccommodation ?? false,
      isUrgent: raw.is_urgent ?? raw.isUrgent ?? false,
      uiIsNegotiable: raw.ui_is_negotiable ?? raw.uiIsNegotiable,
      uiIsFlexibleTime: raw.ui_is_flexible_time ?? raw.uiIsFlexibleTime,
      uiAllowPartial: raw.ui_allow_partial ?? raw.uiAllowPartial,
      uiLocationCity: raw.ui_location_city ?? raw.uiLocationCity ?? pharmacy.suburb,
      uiLocationState: raw.ui_location_state ?? raw.uiLocationState ?? pharmacy.state,
      uiAddressLine: raw.ui_address_line ?? raw.uiAddressLine ?? [
        pharmacy.street_address ?? pharmacy.streetAddress,
        pharmacy.suburb,
        pharmacy.state,
        pharmacy.postcode,
      ].filter(Boolean).join(', '),
      uiDistanceKm: raw.ui_distance_km ?? raw.uiDistanceKm,
      uiIsUrgent: raw.ui_is_urgent ?? raw.uiIsUrgent ?? raw.is_urgent ?? raw.isUrgent,
      pharmacyDetail: {
        name: pharmacy.name,
        streetAddress: pharmacy.street_address ?? pharmacy.streetAddress,
        suburb: pharmacy.suburb,
        state: pharmacy.state,
        postcode: pharmacy.postcode,
      },
      createdAt: raw.created_at ?? raw.createdAt,
      isClosed: raw.is_closed ?? raw.isClosed,
      closedReason: raw.closed_reason ?? raw.closedReason,
    } as Shift;
  }, []);

  useEffect(() => {
    const defaultTitle = 'Shift Opportunity | ChemistTasker';
    const defaultDescription = 'View shift details and apply on ChemistTasker.';
    const origin = window.location.origin;
    const fallbackUrl = `${origin}/shifts/link`;
    const defaultImage = `${origin}/images/ChatGPT Image Jan 18, 2026, 08_14_43 PM.png`;

    if (!shift || !(shift as any).is_public_share) {
      setPageMeta(defaultTitle, defaultDescription);
      setCanonical(fallbackUrl);
      setSocialMeta({
        title: defaultTitle,
        description: defaultDescription,
        url: fallbackUrl,
        image: defaultImage,
        type: 'website',
      });
      setJsonLd('shared-shift');
      setRobotsMeta('noindex,follow');
      return;
    }

    const role = shift.roleNeeded ?? shift.roleLabel ?? 'Shift';
    const location =
      shift.postAnonymously
        ? shift.pharmacyDetail?.suburb
        : shift.pharmacyDetail?.suburb ?? shift.pharmacyDetail?.state;
    const title = `${role} Shift${location ? ` in ${location}` : ''} | ChemistTasker`;
    const firstSlot = (shift.slots ?? [])[0];
    const slotDate = firstSlot?.date ? dayjs(firstSlot.date).format('MMM D, YYYY') : '';
    const slotTime = firstSlot
      ? `${formatClockTime(firstSlot.startTime)}-${formatClockTime(firstSlot.endTime)}`.trim()
      : '';

    const descriptionParts = [
      `${role} shift`,
      location ? `in ${location}` : '',
      slotDate ? `on ${slotDate}` : '',
      slotTime ? `(${slotTime})` : '',
    ]
      .filter(Boolean)
      .join(' ');

    const rawDescription = shift.description ? `${descriptionParts}. ${shift.description}` : descriptionParts;
    const description = rawDescription.length > 280 ? `${rawDescription.slice(0, 277)}...` : rawDescription;

    const canonicalUrl = token ? `${origin}/shifts/link?token=${encodeURIComponent(token)}` : `${origin}/shifts/link`;
    const isClosed = Boolean((shift as any).isClosed ?? (shift as any).is_closed);
    if (isClosed) {
      setRobotsMeta('noindex,follow');
    } else {
      setRobotsMeta();
    }
    setPageMeta(title, description);
    setCanonical(canonicalUrl);
    setSocialMeta({
      title,
      description,
      url: canonicalUrl,
      image: defaultImage,
      type: 'website',
    });

    const orgName = shift.postAnonymously
      ? 'ChemistTasker'
      : shift.pharmacyDetail?.name ?? 'ChemistTasker';
    const locationAddress = shift.uiAddressLine ?? '';
    const slotDates = (shift.slots ?? [])
      .map((slot) => slot.date)
      .filter(Boolean)
      .map((value) => dayjs(value).toISOString());
    const validThrough = slotDates.length ? slotDates.sort().slice(-1)[0] : null;

    const jsonLd: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'JobPosting',
      title: `${role} Shift${location ? ` in ${location}` : ''}`,
      description: description || defaultDescription,
      identifier: {
        '@type': 'PropertyValue',
        name: 'ChemistTasker',
        value: String(shift.id),
      },
      hiringOrganization: {
        '@type': 'Organization',
        name: orgName,
      },
    };

    if (locationAddress) {
      jsonLd.jobLocation = {
        '@type': 'Place',
        address: {
          '@type': 'PostalAddress',
          streetAddress: shift.pharmacyDetail?.streetAddress,
          addressLocality: shift.pharmacyDetail?.suburb,
          addressRegion: shift.pharmacyDetail?.state,
          postalCode: shift.pharmacyDetail?.postcode,
          addressCountry: 'AU',
        },
      };
    }

    if (validThrough) {
      jsonLd.validThrough = validThrough;
    }

    setJsonLd('shared-shift', jsonLd);

    return () => {
      setJsonLd('shared-shift');
    };
  }, [shift]);

  const loadSharedShift = useCallback(async () => {
    const generation = ++requestGeneration.current;
    setShift(null);
    setError(null);
    setLoading(true);
    try {
      if (!token) {
        setError('unavailable');
        return;
      }
      const response: any = await getViewSharedShift({ token });
      if (generation !== requestGeneration.current) return;
      const mappedShift = mapSharedShift(response?.data ?? response);
      setShift(mappedShift);
      if (user && mappedShift?.id) {
        const management = sharedShiftManagementContext(mappedShift);
        const destination = resolveSharedShiftDestination({ user, shiftId: mappedShift.id,
          targetPharmacyId: management?.pharmacyId, canManageShift: Boolean(management), managementPersona: management?.persona });
        if (destination) navigate(sharedShiftDestinationPath(destination, 'web'), { replace: true });
      }
    } catch (err: unknown) {
      if (generation !== requestGeneration.current) return;
      setError(sharedShiftReadRecovery(err, { hasToken: true, signedIn: Boolean(user) }));
    } finally {
      if (generation === requestGeneration.current) {
        setLoading(false);
        setLoadedScope(requestScope);
      }
    }
  }, [token, requestScope, user, navigate, mapSharedShift]);

  useEffect(() => {
    void loadSharedShift();
    return () => { requestGeneration.current++; };
  }, [loadSharedShift]);

  const renderContent = () => {
    if (loading || loadedScope !== requestScope) {
      return (
        <ShiftsBoard
          title="Shift Details"
          shifts={shift ? [shift] : []}
          loading
          onApplyAll={() => { if (!user) setLoginDialogOpen(true); }}
          onApplySlot={() => { if (!user) setLoginDialogOpen(true); }}
          enableSaved={false}
          hideSaveToggle
          readOnlyActions
          disableLocalPersistence
          hideCounterOffer
          hideFiltersAndSort
          hideTabs
        />
      );
    }

    if (error) {
      return (
        <Card sx={{ borderRadius: 3, boxShadow: 6 }}>
          <CardContent role="alert" sx={{ textAlign: 'center' }}>
            <Typography component="h2" variant="h5" color="error" gutterBottom>
              {errorCopy[error].title}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {token ? errorCopy[error].message : 'This link is incomplete. Ask the sender for a new link, or explore other shifts.'}
            </Typography>
            {error === 'sign-in' && <Button sx={{ ...recoveryActionSx, mx: 0.5 }} variant="contained" component={RouterLink} to={loginTo}>Sign in</Button>}
            {error === 'temporary' && <Button sx={{ ...recoveryActionSx, mx: 0.5 }} variant="contained" onClick={loadSharedShift}>Try again</Button>}
            <Button sx={{ ...recoveryActionSx, mx: 0.5 }} variant={error === 'unavailable' ? 'contained' : 'outlined'} component={RouterLink} to="/shifts/public-board">
              Explore other shifts
            </Button>
          </CardContent>
        </Card>
      );
    }

    if (!shift) return null;

    const isClosed = Boolean((shift as any).isClosed ?? (shift as any).is_closed);
    const closedReason =
      (shift as any).closedReason ??
      (shift as any).closed_reason ??
      "This shift doesn't accept candidates anymore.";

    return (
      <>
        {isClosed && (
          <Card sx={{ borderRadius: 3, boxShadow: 6, border: '1px solid #f5c6cb', backgroundColor: '#fff5f6', mb: 3 }}>
            <CardContent sx={{ textAlign: 'center' }}>
              <Typography variant="h6" color="error" gutterBottom>
                {closedReason}
              </Typography>
            </CardContent>
          </Card>
        )}
        {user && <Typography role="status" sx={{ mb: 2 }}>
          You can review this shared opportunity. Applications require an eligible worker account.
        </Typography>}
        <ShiftsBoard
          title="Shift Details"
          shifts={shift ? [shift] : []}
          loading={loading}
          onApplyAll={() => { if (!user) setLoginDialogOpen(true); }}
          onApplySlot={() => { if (!user) setLoginDialogOpen(true); }}
          enableSaved={false}
          hideSaveToggle
          readOnlyActions
          disableLocalPersistence
          hideCounterOffer
          hideFiltersAndSort
          hideTabs
        rejectActionGuard={() => isClosed}
        actionDisabledGuard={() => isClosed || Boolean(user)}
        fallbackToAllShiftsWhenEmpty
        showAllSlots={isClosed}
        onRefresh={loadSharedShift}
        />
      </>
    );
  };

  return (
    <AuthLayout title="Shift Opportunity" maxWidth="lg" noCard showTitle={false}>
      <Container maxWidth="lg" sx={{ py: { xs: 4, md: 6 } }}>
        {renderContent()}
      </Container>
      <Dialog open={loginDialogOpen} onClose={() => setLoginDialogOpen(false)}>
        <DialogTitle>Log in to apply</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" color="text.secondary">
            You need an account to apply or send a counter offer.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setLoginDialogOpen(false)}>Cancel</Button>
          <Button component={RouterLink} to={registerTo} variant="outlined">
            Create account
          </Button>
          <Button component={RouterLink} to={loginTo} variant="contained">
            Log in
          </Button>
        </DialogActions>
      </Dialog>
    </AuthLayout>
  );
};

export default SharedShiftLandingPage;
