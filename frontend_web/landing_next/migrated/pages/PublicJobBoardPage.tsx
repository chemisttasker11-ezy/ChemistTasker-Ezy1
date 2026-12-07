import { useEffect, useState, useCallback, useRef } from 'react';
import { Link as RouterLink, useSearchParams } from '@/public/navigation';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Snackbar,
  Stack,
  Typography,
} from '@mui/material';
import ShiftsBoard from './dashboard/sidebar/ShiftsBoard';
import type { PublicResultsError } from './dashboard/sidebar/ShiftsBoard/types';
import {
  ApiError,
  Shift,
  ShiftCounterOfferPayload,
  expressInterestInPublicShiftService,
  fetchShiftInterests,
  getOnboardingDetail,
  getPublicJobBoard,
  PUBLIC_JOB_ROLE_LABELS, publicJobRoleCode,
  submitShiftCounterOfferService,
} from '@chemisttasker/shared-core';
import AuthLayout from '../layouts/AuthLayout';
import { setCanonical, setPageMeta, setSocialMeta } from '../utils/seo';
import { useAuth } from '../contexts/AuthContext';

type FilterConfig = {
  city: string[];
  roles: string[];
  employmentTypes: string[];
  minRate: number;
  search: string;
  timeOfDay: Array<'morning' | 'afternoon' | 'evening'>;
  dateRange: { start: string; end: string };
  onlyUrgent: boolean;
  next24Hours?: boolean;
  negotiableOnly: boolean;
  flexibleOnly: boolean;
  travelProvided: boolean;
  accommodationProvided: boolean;
  bulkShiftsOnly: boolean;
};

const DEFAULT_FILTERS: FilterConfig = {
  city: [],
  roles: [],
  employmentTypes: [],
  minRate: 0,
  search: '',
  timeOfDay: [],
  dateRange: { start: '', end: '' },
  onlyUrgent: false,
  negotiableOnly: false,
  flexibleOnly: false,
  travelProvided: false,
  accommodationProvided: false,
  bulkShiftsOnly: false,
};

// Include every public role even before the first matching post is published.
const PUBLIC_ROLE_OPTIONS = [...PUBLIC_JOB_ROLE_LABELS];
const NO_APPLIED_IDS: number[] = [];

export default function PublicJobBoardPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [resultsError, setResultsError] = useState<PublicResultsError>();
  const [error, setError] = useState<string | null>(null);
  const [errorOpen, setErrorOpen] = useState(false);
  const [filters, setFilters] = useState<FilterConfig>(DEFAULT_FILTERS);
  const [debouncedFilters, setDebouncedFilters] = useState<FilterConfig>(DEFAULT_FILTERS);
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [totalCount, setTotalCount] = useState<number | undefined>(undefined);
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
  const [appliedShiftIds, setAppliedShiftIds] = useState<number[]>([]);
  const [appliedSlotIds, setAppliedSlotIds] = useState<number[]>([]);
  const [verification, setVerification] = useState<{ userId: number; verified: boolean }>();
  const [applicationStatus, setApplicationStatus] = useState<{ userId: number; available: boolean }>();
  const latestResultsRequest = useRef(0);
  const listingsRef = useRef<HTMLDivElement>(null);
  const hasCurrentApplicationStatus = Boolean(
    user?.id && applicationStatus?.userId === user.id && applicationStatus.available
  );
  const applicationsBlocked = Boolean(user && !hasCurrentApplicationStatus);
  const applicationStatusUnavailable = Boolean(user && (
    applicationStatus?.userId === user.id && applicationStatus?.available === false
  ));

  const coerceVerified = (value: any) => {
    if (value === true || value === 'true' || value === 'True') return true;
    if (value === 1 || value === '1') return true;
    return false;
  };

  useEffect(() => {
    const title = 'Locum pharmacist shifts & pharmacy jobs | ChemistTasker';
    const description = 'Browse locum pharmacist shifts and pharmacy jobs in Australia. Filter by location and dates, then apply with your existing ChemistTasker account.';
    const origin = window.location.origin;
    const baseUrl = `${origin}/shifts/public-board`;
    const org = searchParams.get('organization');
    const canonicalUrl = baseUrl;
    const image = `${origin}/assets/pharmacist-rahul.jpg`;

    setPageMeta(title, description);
    setCanonical(canonicalUrl);
    setSocialMeta({
      title,
      description,
      url: canonicalUrl,
      image,
      type: 'website',
    });
  }, [searchParams]);

  const mapPublicShift = (raw: any): Shift => {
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
      canApply: raw.can_apply ?? raw.canApply,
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
    } as Shift;
  };

  const showError = (message: string) => {
    setError(message);
    setErrorOpen(true);
  };

  const loadShifts = useCallback(
    async (activeFilters: FilterConfig, activePage: number) => {
      const requestId = ++latestResultsRequest.current;
      setLoading(true);
      try {
        const org = searchParams.get('organization');
        const roleFilters = activeFilters.roles
          .map(publicJobRoleCode)
          .filter((value) => Boolean(value));
        const payload: any = {
          organization: org || undefined,
          search: activeFilters.search,
          // Backend expects enum codes (e.g. PHARMACIST), while the UI uses labels.
          roles: roleFilters,
          employment_types: activeFilters.employmentTypes,
          city: activeFilters.city,
          state: [],
          min_rate: activeFilters.minRate || undefined,
          only_urgent: activeFilters.onlyUrgent || undefined,
          next_24_hours: activeFilters.next24Hours || undefined,
          negotiable_only: activeFilters.negotiableOnly || undefined,
          flexible_only: activeFilters.flexibleOnly || undefined,
          travel_provided: activeFilters.travelProvided || undefined,
          accommodation_provided: activeFilters.accommodationProvided || undefined,
          bulk_shifts_only: activeFilters.bulkShiftsOnly || undefined,
          time_of_day: activeFilters.timeOfDay,
          start_date: activeFilters.dateRange.start || undefined,
          end_date: activeFilters.dateRange.end || undefined,
          page: activePage,
          page_size: pageSize,
        };

        const [publicShifts, interests] = await Promise.all([
          getPublicJobBoard(payload),
          // Personal application status is needed to apply, not to browse public listings.
          user?.id ? fetchShiftInterests({ userId: user.id }).catch(() => null) : Promise.resolve([]),
        ]);
        // Only the latest search/page request may replace the visible list.
        if (requestId !== latestResultsRequest.current) return;
        const list = Array.isArray(publicShifts?.results)
          ? publicShifts.results
          : Array.isArray(publicShifts)
            ? publicShifts
            : [];
        setShifts((list as any[]).map(mapPublicShift));
        setResultsError(undefined);
        setTotalCount((publicShifts as any)?.count);

        const nextShiftIds = new Set<number>();
        const nextSlotIds = new Set<number>();
        setApplicationStatus(user?.id ? { userId: user.id, available: interests !== null } : undefined);
        (interests ?? []).forEach((interest) => {
          if (interest.slotId != null) {
            nextSlotIds.add(interest.slotId);
          } else if (typeof interest.shift === 'number') {
            nextShiftIds.add(interest.shift);
          }
        });
        setAppliedShiftIds(Array.from(nextShiftIds));
        setAppliedSlotIds(Array.from(nextSlotIds));
      } catch (err) {
        if (requestId === latestResultsRequest.current) {
          console.error('Failed to load public shifts', err);
          const invalidOrganization = searchParams.has('organization')
            && err instanceof ApiError && err.status === 400
            && err.payload != null && typeof err.payload === 'object' && 'organization' in err.payload;
          setResultsError(invalidOrganization ? 'invalid-organization' : 'unavailable');
        }
      } finally {
        if (requestId === latestResultsRequest.current) setLoading(false);
      }
    },
    [searchParams, user?.id]
  );

  useEffect(() => {
    const handle = setTimeout(() => setDebouncedFilters(filters), 350);
    return () => clearTimeout(handle);
  }, [filters]);

  useEffect(() => {
    // Resetting pagination is immediate. Wait for the new filters instead of
    // asking for page one of the old search during that debounce window.
    if (filters !== debouncedFilters) return;
    void loadShifts(debouncedFilters, page);
    return () => { latestResultsRequest.current += 1; };
  }, [filters, debouncedFilters, page, loadShifts]);

  const requireLogin = () => setLoginDialogOpen(true);

  useEffect(() => {
    const userId = user?.id;
    if (!user || !userId) return;
    let current = true;
    const fetchVerification = async () => {
      const initialVerified =
        coerceVerified((user as any)?.verified) ||
        coerceVerified((user as any)?.pharmacist_profile?.verified) ||
        coerceVerified((user as any)?.other_staff_profile?.verified);
      setVerification({ userId, verified: initialVerified });

      const roleKey =
        user.role === 'PHARMACIST' ? 'pharmacist' :
        user.role === 'OTHER_STAFF' ? 'other_staff' :
        user.role === 'EXPLORER' ? 'explorer' :
        user.role === 'OWNER' ? 'owner' :
        null;
      if (!roleKey) return;

      try {
        const onboarding: any = await getOnboardingDetail(roleKey);
        const verifiedFlag =
          onboarding?.verified ??
          onboarding?.data?.verified ??
          (roleKey === 'pharmacist' ? onboarding?.ahpra_verified : undefined);
        if (current) setVerification({ userId, verified: coerceVerified(verifiedFlag) });
      } catch (err) {
        console.warn('Failed to fetch onboarding verification', err);
      }
    };

    void fetchVerification();
    return () => { current = false; };
  }, [user]);

  const requireVerified = () => {
    if (!user) {
      requireLogin();
      throw new Error('Login required.');
    }
    // The cards and mutation handlers both keep submissions closed until the
    // current account's prior applications have been checked.
    if (applicationsBlocked) throw new Error('Application status unavailable.');
    if (verification?.userId !== user.id || !verification?.verified) {
      const msg = 'Verify your profile (email and mobile, plus AHPRA for pharmacists and interns) before applying for public shifts.';
      showError(msg);
      throw new Error(msg);
    }
  };

  const handleApplyAll = async (shift: Shift) => {
    requireVerified();
    try {
      const slots = shift.slots ?? [];
      if (shift.singleUserOnly || slots.length === 0) {
        await expressInterestInPublicShiftService({ shiftId: shift.id, slotId: null });
        setAppliedShiftIds((prev) => Array.from(new Set([...prev, shift.id])));
        return;
      }

      const slotIds = slots.map((slot) => slot.id);
      await expressInterestInPublicShiftService({ shiftId: shift.id, slotIds } as any);
      setAppliedSlotIds((prev) => Array.from(new Set([...prev, ...slotIds])));
    } catch (err) {
      console.error('Failed to express interest', err);
      showError('Failed to express interest in this shift.');
      throw err;
    }
  };

  const handleApplySlot = async (shift: Shift, slotId: number) => {
    requireVerified();
    try {
      await expressInterestInPublicShiftService({ shiftId: shift.id, slotId });
      setAppliedSlotIds((prev) => Array.from(new Set([...prev, slotId])));
    } catch (err) {
      console.error('Failed to express interest in slot', err);
      showError('Failed to express interest in this slot.');
      throw err;
    }
  };

  const handleApplySlots = async (shift: Shift, slotIds: number[]) => {
    requireVerified();
    try {
      const uniqueSlotIds = Array.from(new Set(slotIds)).filter((slotId) => Number.isFinite(slotId));
      if (uniqueSlotIds.length === 0) return;
      await expressInterestInPublicShiftService({ shiftId: shift.id, slotIds: uniqueSlotIds } as any);
      setAppliedSlotIds((prev) => Array.from(new Set([...prev, ...uniqueSlotIds])));
    } catch (err) {
      console.error('Failed to express interest in slots', err);
      showError('Failed to express interest in the selected slots.');
      throw err;
    }
  };

  const handleSubmitCounterOffer = async (payload: ShiftCounterOfferPayload) => {
    requireVerified();
    try {
      await submitShiftCounterOfferService(payload);
    } catch (err) {
      console.error('Failed to submit counter offer', err);
      showError('Failed to submit counter offer.');
      throw err;
    }
  };

  const handleFiltersChange = (nextFilters: FilterConfig) => {
    setPage(1);
    setFilters(nextFilters);
  };

  const handleCloseError = () => setErrorOpen(false);
  const accountDestination = (path: '/login' | '/register') => {
    const query = searchParams.toString();
    return `${path}?next=${encodeURIComponent(`/shifts/public-board${query ? `?${query}` : ''}`)}`;
  };

  return (
    <AuthLayout title="Public Job Board" maxWidth={false} noCard showTitle={false}>
      <Box sx={{ px: { xs: 0, md: 1 }, py: { xs: 1.5, md: 2.5 } }}>
        {applicationStatusUnavailable && !resultsError && (
          <Paper variant="outlined" sx={{ p: { xs: 2.25, md: 3 }, mb: 2, borderRadius: '14px', borderColor: 'var(--public-line)' }}>
            <div role="status">
              <Typography component="h2" sx={{ fontSize: 21, color: 'var(--public-ink)' }}>
                We couldn’t check your application status
              </Typography>
              <Typography variant="body2" sx={{ mt: 0.75, color: 'var(--public-muted)' }}>
                You can still browse shifts. Check again before applying or sending a counter offer.
              </Typography>
            </div>
            <Button
              variant="outlined"
              disabled={loading || filters !== debouncedFilters}
              onClick={() => {
                listingsRef.current?.focus();
                void loadShifts(debouncedFilters, page);
              }}
              sx={{ mt: 1.75, minHeight: 44, '&:focus-visible': { outline: '2px solid var(--public-purple)', outlineOffset: 3 } }}
            >
              Check application status again
            </Button>
          </Paper>
        )}
        <Box
          ref={listingsRef}
          tabIndex={-1}
          role="group"
          aria-label="Shift listings"
          sx={{ minWidth: 0, width: '100%', '&:focus-visible': { outline: '2px solid var(--public-purple)', outlineOffset: 3 } }}
        >
          <ShiftsBoard
            key={user ? 'account-' + user.id : 'public'}
            title="Public Job Board"
            publicPresentation
            shifts={shifts}
            loading={loading || filters !== debouncedFilters}
            publicResultsError={resultsError}
            useServerFiltering
            filters={filters}
            onFiltersChange={handleFiltersChange}
            totalCount={totalCount}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            enableSaved={false}
            hideSaveToggle
            readOnlyActions={!user}
            disableLocalPersistence
            roleOptionsOverride={PUBLIC_ROLE_OPTIONS}
            initialAppliedShiftIds={hasCurrentApplicationStatus ? appliedShiftIds : NO_APPLIED_IDS}
            initialAppliedSlotIds={hasCurrentApplicationStatus ? appliedSlotIds : NO_APPLIED_IDS}
            initialRejectedShiftIds={[]}
            initialRejectedSlotIds={[]}
            onApplyAll={handleApplyAll}
            onApplySlot={handleApplySlot}
            onApplySlots={handleApplySlots}
            onSubmitCounterOffer={handleSubmitCounterOffer}
            actionDisabledGuard={applicationsBlocked ? () => true : undefined}
            disableSlotActions={applicationsBlocked}
            hideCounterOffer={!user || applicationsBlocked}
            onRefresh={() => loadShifts(debouncedFilters, page)}
          />
        </Box>
        {!user && resultsError !== 'invalid-organization' && (
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={{ xs: 0.5, sm: 1 }}
            alignItems={{ xs: 'flex-start', sm: 'center' }}
            sx={{ mt: 3, pt: 1.5, borderTop: '1px solid var(--public-line)' }}
          >
            <Typography variant="body2" sx={{ color: 'var(--public-muted)' }}>
              Ready to apply?
            </Typography>
            <Stack direction="row" flexWrap="wrap" columnGap={0.5}>
              <Button component={RouterLink} to={accountDestination('/login')} sx={{ minHeight: 44 }}>
                Log in
              </Button>
              <Button component={RouterLink} to={accountDestination('/register')} sx={{ minHeight: 44 }}>
                Create account
              </Button>
            </Stack>
          </Stack>
        )}
      </Box>

        <Dialog open={loginDialogOpen} onClose={() => setLoginDialogOpen(false)}>
          <DialogTitle>Log in to apply</DialogTitle>
          <DialogContent dividers>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              You need an account to apply or send a counter offer.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setLoginDialogOpen(false)}>Cancel</Button>
            <Button component={RouterLink} to={accountDestination('/register')} variant="outlined">
              Create account
            </Button>
            <Button component={RouterLink} to={accountDestination('/login')} variant="contained">
              Log in
            </Button>
          </DialogActions>
        </Dialog>

        <Snackbar open={errorOpen} autoHideDuration={4000} onClose={handleCloseError}>
          <Alert severity="error" onClose={handleCloseError} sx={{ width: '100%' }}>
            {error}
          </Alert>
        </Snackbar>
      </AuthLayout>
  );
}
