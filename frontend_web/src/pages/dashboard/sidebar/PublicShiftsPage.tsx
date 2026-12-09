import { AwaitingBookingReview } from './AwaitingBookingReview';
import { WorkerOfferRequirementsInbox } from '../../../features/offers/OfferRequirements';
import { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { Typography, Snackbar, Alert, Box, Button, Chip, Paper, Stack } from '@mui/material';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../contexts/AuthContext';
import ShiftsBoard from './ShiftsBoard';
import { workerAvailabilityPath } from './ShiftsBoard/utils/workerBoardSettings';
import DatedWorkerOffers from './ShiftsBoard/components/DatedWorkerOffers';
import { isSameWorkerOfferOccurrence, splitWorkerPendingOffers, type WorkerOfferOccurrence } from './ShiftsBoard/utils/recurringWorkerOffers';
import {
  Shift,
  ShiftCounterOfferPayload,
  ShiftInterest,
  ShiftOffer,
  deleteSavedShift,
  fetchShiftOffersService,
  expressInterestInPublicShiftService,
  fetchPublicShifts,
  fetchSavedShifts,
  fetchShiftInterests,
  acceptShiftOfferService,
  declineShiftOfferService,
  saveShift,
  PaginatedResponse,
  getOnboardingDetail,
} from '@chemisttasker/shared-core';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import { getSessionGeneration, watchSession } from '../../../../landing_next/shared/browser-session';
import { submitCounterOfferDirect } from './ShiftsBoard/utils/submitCounterOffer';
import ShiftEngagementTermsDialog from './ShiftsBoard/components/ShiftEngagementTermsDialog';
import type { ShiftOfferAcceptancePayload } from '@chemisttasker/shared-core';
import PageHeader from "../../../components/ui/PageHeader";
import SegmentTabs, { tabPanelProps } from "../../../components/ui/SegmentTabs";
import { STAFF_SECTION_COPY, StaffShiftCentreTabs, workerBrowseLayoutSx } from "../shiftCenter/StaffShiftCentreTabs";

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

type DatedOfferIssue = { kind: 'unavailable' | 'changed' | 'retry' | 'setup'; message: string };

function offerNoLongerAvailable(error: unknown) {
  const issue = error as { status?: number; response?: { status?: number }; message?: string } | null;
  const status = issue?.status ?? issue?.response?.status;
  return status === 404 || status === 410 || issue?.message === 'The selected offer is no longer available.';
}

type PublicShiftsPageProps = {
  activeTabOverride?: 'browse' | 'saved' | 'interested' | 'rejected' | 'accepted';
  onActiveTabChange?: (tab: 'browse' | 'saved' | 'interested' | 'rejected' | 'accepted') => void;
  hideTabs?: boolean;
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

export default function PublicShiftsPage({
  activeTabOverride,
  onActiveTabChange,
  hideTabs,
}: PublicShiftsPageProps = {}) {
  const auth = useAuth();
  const user = auth?.user;
  if (!user) return null;
  const { workspace, selectedPharmacyId } = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();
  const availabilityPath = workerAvailabilityPath(user.role, auth?.activePersona, location.pathname);
  const workerOnboardingPath =
    user.role === 'PHARMACIST'
      ? '/dashboard/pharmacist/onboarding?step=payment'
      : user.role === 'OTHER_STAFF'
        ? '/dashboard/otherstaff/onboarding?step=payment'
        : '/dashboard';
  const queryTab = useMemo(() => new URLSearchParams(location.search).get('tab'), [location.search]);
  const coerceVerified = (value: any) => {
    if (value === true || value === 'true' || value === 'True') return true;
    if (value === 1 || value === '1') return true;
    return false;
  };
  const initialVerified =
    coerceVerified((user as any)?.verified) ||
    coerceVerified((user as any)?.pharmacist_profile?.verified) ||
    coerceVerified((user as any)?.other_staff_profile?.verified);
  const [isVerified, setIsVerified] = useState<boolean>(initialVerified);

  const [shifts, setShifts] = useState<Shift[]>([]);
  const latestResultsRequest = useRef(0);
  useEffect(() => () => { latestResultsRequest.current += 1; }, []);
  const [loading, setLoading] = useState(true);
  const [boardLoadFailed, setBoardLoadFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorOpen, setErrorOpen] = useState(false);
  const [appliedShiftIds, setAppliedShiftIds] = useState<number[]>([]);
  const [appliedSlotIds, setAppliedSlotIds] = useState<number[]>([]);
  const [filters, setFilters] = useState<FilterConfig>(DEFAULT_FILTERS);
  const [debouncedFilters, setDebouncedFilters] = useState<FilterConfig>(DEFAULT_FILTERS);
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const [totalCount, setTotalCount] = useState<number | undefined>(undefined);
  const [savedShiftIds, setSavedShiftIds] = useState<Set<number>>(new Set());
  const [savedMap, setSavedMap] = useState<Map<number, number>>(new Map()); // shiftId -> savedId
  const [boardTab, setBoardTab] = useState<'browse' | 'saved' | 'interested' | 'rejected' | 'accepted'>(
    activeTabOverride ?? 'browse'
  );
  const [offers, setOffers] = useState<ShiftOffer[]>([]);
  const [awaitingBookings, setAwaitingBookings] = useState<ShiftOffer[]>([]);
  const [payrollActivationOffers, setPayrollActivationOffers] = useState<ShiftOffer[]>([]);
  const [offersLoading, setOffersLoading] = useState(false);
  const [offersLoadFailed, setOffersLoadFailed] = useState(false);
  const [datedOfferIssue, setDatedOfferIssue] = useState<DatedOfferIssue | null>(null);
  const offerIssueHeading = useRef<HTMLDivElement>(null);
  const offersRequest = useRef<AbortController | null>(null);
  const [termsOffers, setTermsOffers] = useState<ShiftOffer[]>([]);
  const [termsOccurrence, setTermsOccurrence] = useState<WorkerOfferOccurrence | null>(null);
  const clearTerms = () => {
    setTermsOffers([]);
    setTermsOccurrence(null);
  };
  const [termsConfirming, setTermsConfirming] = useState(false);
  const pendingOfferReview = useRef<AbortController | null>(null);
  const offerReviewKey = `${user.id}:${auth?.activePersona}:${workspace}:${selectedPharmacyId ?? 'all'}:${boardTab}`;
  const reviewScopeRef = useRef({ key: offerReviewKey, generation: getSessionGeneration(), live: true });
  if (reviewScopeRef.current.key !== offerReviewKey) {
    reviewScopeRef.current = { key: offerReviewKey, generation: getSessionGeneration(), live: true };
  }
  const reviewScope = reviewScopeRef.current;
  const reviewIsCurrent = () => reviewScope.live && reviewScopeRef.current === reviewScope && getSessionGeneration() === reviewScope.generation;
  useEffect(() => {
    reviewScope.live = true;
    setTermsOffers([]);
    setTermsOccurrence(null);
    setTermsConfirming(false);
    setDatedOfferIssue(null);
    setOffersLoadFailed(false);
    const stop = watchSession(() => {
      if (!reviewIsCurrent()) {
        pendingOfferReview.current?.abort();
        offersRequest.current?.abort();
        setOffersLoading(false);
        setDatedOfferIssue(null);
        setTermsOffers([]);
        setTermsOccurrence(null);
        setTermsConfirming(false);
      }
    });
    return () => { reviewScope.live = false; pendingOfferReview.current?.abort(); offersRequest.current?.abort(); stop(); };
  }, [offerReviewKey]);

  useEffect(() => {
    if (!datedOfferIssue) return;
    offerIssueHeading.current?.focus({ preventScroll: true });
    offerIssueHeading.current?.scrollIntoView({ block: 'start' });
  }, [datedOfferIssue]);

  useEffect(() => {
    if (activeTabOverride) {
      setBoardTab(activeTabOverride);
    }
  }, [activeTabOverride]);

  useEffect(() => {
    if (activeTabOverride) return;
    if (queryTab === 'accepted') {
      setBoardTab('accepted');
    }
  }, [activeTabOverride, queryTab]);

  const showError = (message: string) => {
    setError(message && message.trim().length > 0 ? message : 'Something went wrong. Please try again.');
    setErrorOpen(true);
  };
  const errorMessage = (err: unknown, fallback: string) =>
    err instanceof Error && err.message.trim().length > 0 ? err.message : fallback;

  useEffect(() => {
    if (!user) return;
    if (user.role !== 'PHARMACIST' && user.role !== 'OTHER_STAFF') return;
    const isPlatform = workspace === 'platform';
    const isOnPublic =
      location.pathname.includes('/dashboard/pharmacist/shifts/public') ||
      location.pathname.includes('/dashboard/otherstaff/shifts/public');
    if (!isPlatform && isOnPublic) {
      const target = location.pathname.includes('/dashboard/pharmacist')
        ? '/dashboard/pharmacist/shifts/community'
        : '/dashboard/otherstaff/shifts/community';
      navigate(target, { replace: true });
    }
  }, [workspace, location.pathname, navigate, user]);


  const loadSaved = useCallback(async () => {
    try {
      const saved = await fetchSavedShifts();
      const ids = new Set<number>();
      const map = new Map<number, number>();
      saved.forEach((entry: any) => {
        if (typeof entry.shift === 'number') {
          ids.add(entry.shift);
          if (entry.id) {
            map.set(entry.shift, entry.id);
          }
        }
      });
      setSavedShiftIds(ids);
      setSavedMap(map);
    } catch (err) {
      console.error('Failed to load saved shifts', err);
    }
  }, []);

  const loadShifts = useCallback(
    async (activeFilters: FilterConfig, activePage: number) => {
      const requestId = ++latestResultsRequest.current;
      setLoading(true);
      setBoardLoadFailed(false);
      setError(null);
      try {
        const apiFilters = {
          search: activeFilters.search,
          roles: activeFilters.roles,
          employmentTypes: activeFilters.employmentTypes,
          city: activeFilters.city,
          state: [],
          minRate: activeFilters.minRate || undefined,
          onlyUrgent: activeFilters.onlyUrgent || undefined,
          next24Hours: activeFilters.next24Hours || undefined,
          negotiableOnly: activeFilters.negotiableOnly || undefined,
          flexibleOnly: activeFilters.flexibleOnly || undefined,
          travelProvided: activeFilters.travelProvided || undefined,
          accommodationProvided: activeFilters.accommodationProvided || undefined,
          bulkShiftsOnly: activeFilters.bulkShiftsOnly || undefined,
          timeOfDay: activeFilters.timeOfDay,
          startDate: activeFilters.dateRange.start || undefined,
          endDate: activeFilters.dateRange.end || undefined,
          page: activePage,
          pageSize,
        };

        const [publicShifts, interests] = await Promise.all([
          fetchPublicShifts(apiFilters) as Promise<PaginatedResponse<Shift>>,
          fetchShiftInterests({ userId: user.id }),
        ]);
        if (requestId !== latestResultsRequest.current) return;

        const available = (publicShifts.results ?? []).filter((shift: Shift) => {
          const slots = shift.slots ?? [];
          if (slots.length === 0) return true;
          const assignedSlotCount = shift.slotAssignments?.length ?? 0;
          return assignedSlotCount < slots.length;
        });

        setShifts(available);
        setTotalCount(publicShifts.count);

        const nextShiftIds = new Set<number>();
        const nextSlotIds = new Set<number>();
        interests.forEach((interest: ShiftInterest) => {
          if (interest.slotId != null) {
            nextSlotIds.add(interest.slotId);
          } else if (typeof interest.shift === 'number') {
            nextShiftIds.add(interest.shift);
          }
        });
        setAppliedShiftIds(Array.from(nextShiftIds));
        setAppliedSlotIds(Array.from(nextSlotIds));
      } catch (err) {
        if (requestId !== latestResultsRequest.current) return;
        console.error('Failed to load public shifts', err);
        setBoardLoadFailed(true);
        showError('Failed to load public shifts.');
      } finally {
        if (requestId === latestResultsRequest.current) setLoading(false);
      }
    },
    [user.id]
  );

  useEffect(() => {
    loadSaved();
  }, [loadSaved]);

  // Fetch onboarding verification status to avoid false negatives
  useEffect(() => {
    const fetchVerification = async () => {
      try {
        const roleKey =
          user.role === 'PHARMACIST' ? 'pharmacist' :
          user.role === 'OTHER_STAFF' ? 'other_staff' :
          user.role === 'EXPLORER' ? 'explorer' :
          user.role === 'OWNER' ? 'owner' :
          null;
        if (!roleKey) return;
        const onboarding: any = await getOnboardingDetail(roleKey);
        const verifiedFlag =
          onboarding?.verified ??
          onboarding?.data?.verified ??
          (roleKey === 'pharmacist' ? onboarding?.ahpra_verified : undefined);
        setIsVerified(coerceVerified(verifiedFlag));
      } catch (err) {
        console.warn('Failed to fetch onboarding verification', err);
      }
    };
    fetchVerification();
  }, [user.role]);

  useEffect(() => {
    const handle = setTimeout(() => setDebouncedFilters(filters), 350);
    return () => clearTimeout(handle);
  }, [filters]);

  useEffect(() => {
    loadShifts(debouncedFilters, page);
  }, [debouncedFilters, page, loadShifts]);

  const handleApplyAll = async (shift: Shift) => {
    if (!isVerified) {
      const msg = 'Verify your profile (email and mobile, plus AHPRA for pharmacists and interns) before applying for public shifts.';
      showError(msg);
      throw new Error(msg);
    }
    try {
      const slots = shift.slots ?? [];
      if (shift.singleUserOnly || slots.length === 0) {
        await expressInterestInPublicShiftService({ shiftId: shift.id, slotId: null });
        setAppliedShiftIds((prev) => Array.from(new Set([...prev, shift.id])));
        return;
      }

      await expressInterestInPublicShiftService({ shiftId: shift.id, slotIds: slots.map((slot) => slot.id) } as any);
      setAppliedSlotIds((prev) => Array.from(new Set([...prev, ...slots.map((slot) => slot.id)])));
    } catch (err) {
      console.error('Failed to express interest', err);
      showError(errorMessage(err, 'Failed to express interest in this shift.'));
      throw err;
    }
  };

  const handleApplySlot = async (shift: Shift, slotId: number) => {
    if (!isVerified) {
      const msg = 'Verify your profile (email and mobile, plus AHPRA for pharmacists and interns) before applying for public shifts.';
      showError(msg);
      throw new Error(msg);
    }
    try {
      await expressInterestInPublicShiftService({ shiftId: shift.id, slotId });
      setAppliedSlotIds((prev) => Array.from(new Set([...prev, slotId])));
    } catch (err) {
      console.error('Failed to express interest in slot', err);
      showError(errorMessage(err, 'Failed to express interest in this slot.'));
      throw err;
    }
  };

  const handleToggleSave = async (shiftId: number) => {
    const savedId = savedMap.get(shiftId);
    if (savedId) {
      try {
        await deleteSavedShift(savedId);
        const next = new Set(savedShiftIds);
        next.delete(shiftId);
        setSavedShiftIds(next);
        const nextMap = new Map(savedMap);
        nextMap.delete(shiftId);
        setSavedMap(nextMap);
      } catch (err) {
        console.error('Failed to unsave shift', err);
        showError('Failed to unsave this shift.');
      }
      return;
    }
    try {
      const created = await saveShift(shiftId);
      const next = new Set(savedShiftIds);
      next.add(shiftId);
      setSavedShiftIds(next);
      const nextMap = new Map(savedMap);
      if (created?.id) nextMap.set(shiftId, created.id);
      setSavedMap(nextMap);
    } catch (err) {
      console.error('Failed to save shift', err);
      showError('Failed to save this shift.');
    }
  };

  const handleFiltersChange = (nextFilters: FilterConfig) => {
    setFilters(nextFilters);
    setPage(1);
  };

  const handleSubmitCounterOffer = async (payload: ShiftCounterOfferPayload) => {
    if (!isVerified) {
      const msg = 'Verify your profile (email and mobile, plus AHPRA for pharmacists and interns) before applying for public shifts.';
      throw new Error(msg);
    }
    try {
      await submitCounterOfferDirect(payload);
    } catch (err) {
      console.error('Failed to submit counter offer', err);
      throw new Error(errorMessage(err, 'Failed to submit counter offer.'));
    }
  };

  const handleCloseError = () => setErrorOpen(false);

  const handleBoardTabChange = (tab: 'browse' | 'saved' | 'interested' | 'rejected' | 'accepted') => {
    setBoardTab(tab);
    onActiveTabChange?.(tab);
  };

  const loadOffers = useCallback(async () => {
    const scope = reviewScopeRef.current;
    if (!scope.live || getSessionGeneration() !== scope.generation) return false;
    offersRequest.current?.abort();
    const request = new AbortController();
    offersRequest.current = request;
    const isCurrent = () => !request.signal.aborted && offersRequest.current === request &&
      scope.live && reviewScopeRef.current === scope && getSessionGeneration() === scope.generation;
    setOffersLoading(true);
    setOffersLoadFailed(false);
    try {
      const [pending, accepted, awaiting] = await Promise.all([
        fetchShiftOffersService({ status: 'PENDING', signal: request.signal }),
        fetchShiftOffersService({ status: 'ACCEPTED', signal: request.signal }),
        fetchShiftOffersService({ status: 'ACCEPTED_AWAITING_PAYMENT', signal: request.signal }),
      ]);
      if (!isCurrent()) return false;
      setAwaitingBookings(awaiting.filter((offer) => offer.shiftDetail?.visibility === 'PLATFORM'));
      setOffers(pending as ShiftOffer[]);
      setPayrollActivationOffers(
        (accepted as ShiftOffer[]).filter((offer) => {
          const preview = offer.engagementTermsPreview;
          return (
            offer.paymentPreferenceSnapshot === 'TFN'
            && offer.engagementKind === 'SHIFT_EMPLOYMENT'
            && !offer.payrollActivatedAt
            && offer.settlementChannel === 'TIMESHEET_ONLY'
            && preview?.payrollActivationRequired === true
          );
        }),
      );
      return true;
    } catch (err) {
      if (isCurrent()) {
        console.error('Failed to load offers', err);
        setOffersLoadFailed(true);
      }
      return false;
    } finally {
      if (isCurrent()) setOffersLoading(false);
      if (offersRequest.current === request) offersRequest.current = null;
    }
  }, []);

  const refreshOffers = async () => {
    if (await loadOffers()) setDatedOfferIssue(null);
  };

  useEffect(() => {
    if (boardTab === 'accepted') {
      loadOffers();
    }
  }, [boardTab, loadOffers]);

  const offersByShift = useMemo(() => {
    const map = new Map<number, ShiftOffer[]>();
    offers.forEach((offer) => {
      if (String(offer.status ?? '').toUpperCase() !== 'PENDING' || offer.user !== Number(user?.id)) return;
      const shift = offer.shiftDetail;
      if (!shift) return;
      const list = map.get(shift.id) ?? [];
      list.push(offer);
      map.set(shift.id, list);
    });
    return map;
  }, [offers, user?.id]);
  const { dated, legacy } = useMemo(() => splitWorkerPendingOffers(offersByShift), [offersByShift]);

  const offerShifts = useMemo(() => {
    return Array.from(legacy.entries())
      .map(([, shiftOffers]) => {
        const shift = shiftOffers[0]?.shiftDetail as Shift | undefined;
        if (!shift) return null;

        const offerSlotIds = new Set<number>();
        const offerStatusBySlot: Record<number, string> = {};
        const shiftLevelOfferStatus = String(shiftOffers[0]?.status ?? '').toUpperCase();
        shiftOffers.forEach((offer) => {
          const raw = offer.slot ?? (offer as any).slotId ?? offer.slotDetail?.id ?? null;
          const n = Number(raw);
          if (!Number.isFinite(n)) return;
          offerSlotIds.add(n);
          offerStatusBySlot[n] = String(offer.status ?? '').toUpperCase();
        });

        if (offerSlotIds.size === 0) {
          return shift;
        }

        const slots = (shift.slots ?? []).filter((slot: any) => {
          const n = Number(slot?.id);
          return Number.isFinite(n) && offerSlotIds.has(n);
        });
        return ({
          ...shift,
          slots: slots.length > 0 ? slots : shift.slots,
          __offerStatusBySlot: offerStatusBySlot,
          __shiftOfferStatus: shiftLevelOfferStatus,
        } as Shift);
      })
      .filter(Boolean) as Shift[];
  }, [legacy]);

  const acceptOffers = async (list: ShiftOffer[], payload?: ShiftOfferAcceptancePayload, expected?: WorkerOfferOccurrence) => {
    if (list.length === 0 || !reviewIsCurrent()) return;
    const cancellationRequired = (offer: ShiftOffer) =>
      offer.engagementTermsPreview?.cancellationPolicyConsentRequired === true;
    const recheckCancellation = Boolean(payload && list.some(cancellationRequired));
    const reviewed = recheckCancellation ? new Map(list.map(offer => [offer.id, offer])) : null;
    if (reviewed && payload?.cancellationPolicyAccepted !== true) return;
    if (!payload || expected || recheckCancellation) {
      const reviewedVersion = expected && payload ? list[0]?.engagementTermsPreview?.termsVersion : undefined;
      if (pendingOfferReview.current && !pendingOfferReview.current.signal.aborted) return;
      const request = new AbortController();
      pendingOfferReview.current = request;
      setTermsConfirming(true);
      try {
        list = await fetchShiftOffersService({ status: 'PENDING', offerIds: list.map(offer => offer.id), signal: request.signal });
        if (request.signal.aborted || !reviewIsCurrent()) return;
      } catch (failure) {
        if (!request.signal.aborted && reviewIsCurrent()) {
          if (expected) {
            clearTerms();
            setDatedOfferIssue(offerNoLongerAvailable(failure)
              ? { kind: 'unavailable', message: 'This offer is no longer available. Nothing was accepted.' }
              : { kind: 'retry', message: 'We couldn’t check this offer. Nothing was accepted.' });
          } else showError('Could not refresh this offer. Please try again.');
        }
        return;
      } finally {
        if (pendingOfferReview.current === request) {
          pendingOfferReview.current = null;
          if (!request.signal.aborted) setTermsConfirming(false);
        }
      }
      if (expected && (list.length !== 1 || list[0].user !== Number(user?.id) ||
          !isSameWorkerOfferOccurrence(expected, list[0]))) {
        clearTerms();
        setDatedOfferIssue({ kind: 'changed', message: 'The offer’s date, time or rate changed. Nothing was accepted. Check the latest details before responding.' });
        await loadOffers();
        return;
      }
      if (expected && payload && (!reviewedVersion || list[0].engagementTermsPreview?.termsVersion !== reviewedVersion)) {
        clearTerms();
        setDatedOfferIssue({ kind: 'changed', message: 'The shift terms changed. Nothing was accepted. Review the updated offer before responding.' });
        await loadOffers();
        return;
      }
      if (reviewed && (list.length !== reviewed.size || list.some(offer => {
        const prior = reviewed.get(offer.id);
        const version = offer.engagementTermsPreview?.termsVersion;
        return !prior || offer.user !== Number(user.id) || cancellationRequired(offer) !== cancellationRequired(prior)
          || version !== prior.engagementTermsPreview?.termsVersion || (cancellationRequired(offer) && !version);
      }))) {
        clearTerms();
        showError('The cancellation policy or shift terms changed. Reopen the offer and review them again.');
        return;
      }
      const blocked = list.some((offer) => Boolean(offer.engagementTermsPreview?.blocked));
      if (blocked) {
        if (expected) {
          clearTerms();
          setDatedOfferIssue({ kind: 'setup', message: 'Complete your private payment details before confirming this date. Nothing was accepted.' });
        } else showError('This offer cannot be confirmed until the required onboarding/payment details are completed.');
        return;
      }
      const requiresReview = list.some((offer) =>
        offer.engagementTermsPreview?.acceptanceRequired || offer.engagementTermsPreview?.scheduleOverlapWarning === true
          || cancellationRequired(offer)
      );
      if (!payload && requiresReview) {
        setTermsOffers(list);
        setTermsOccurrence(expected ?? null);
        return;
      }
    }
    if (!reviewIsCurrent()) return;
    setTermsConfirming(true);
    try {
      const { cancellationPolicyAccepted, ...existingConsent } = payload ?? {};
      await Promise.all(list.map((offer) => acceptShiftOfferService(offer.id, {
        ...existingConsent, termsVersion: offer.engagementTermsPreview?.termsVersion,
        ...(cancellationRequired(offer) && cancellationPolicyAccepted === true ? { cancellationPolicyAccepted } : {}),
      })));
      if (!reviewIsCurrent()) return;
      clearTerms();
      await loadOffers();
    } catch (err) {
      if (!reviewIsCurrent()) return;
      const errorCode = (err as any)?.payload?.code ?? (err as any)?.response?.data?.code ?? (err as any)?.code;
      if (errorCode === 'TERMS_CHANGED' || errorCode === 'cancellation_agreement_required' || errorCode === 'cancellation_terms_changed') {
        // Never leave a stale consent sheet open. Re-open from freshly fetched previews.
        clearTerms();
        await loadOffers();
        if (expected) setDatedOfferIssue({ kind: 'changed', message: 'The offer terms changed. Reopen the offer to review the latest terms.' });
        else showError('Shift engagement terms changed. Please reopen the offer and review the updated terms.');
        return;
      }
      showError(errorMessage(err, 'Failed to confirm the shift offer.'));
      throw err;
    } finally {
      if (reviewIsCurrent()) setTermsConfirming(false);
    }
  };

  const handleConfirmDated = async (expected: WorkerOfferOccurrence) => {
    if (boardTab !== 'accepted' || termsConfirming || offersLoading || offersLoadFailed || !reviewIsCurrent()) return;
    setDatedOfferIssue(null);
    const selected = dated.find(row => isSameWorkerOfferOccurrence(expected, row.offer));
    if (!selected) {
      setDatedOfferIssue({ kind: 'unavailable', message: 'This offer is no longer available. Nothing was accepted.' });
      return;
    }
    try {
      await acceptOffers([selected.offer], undefined, expected);
    } catch {
      // acceptOffers has already displayed the failure.
    }
  };

  const handleDeclineDated = async (expected: WorkerOfferOccurrence) => {
    if (boardTab !== 'accepted' || termsConfirming || offersLoading || offersLoadFailed || !reviewIsCurrent() ||
        (pendingOfferReview.current && !pendingOfferReview.current.signal.aborted)) return;
    setDatedOfferIssue(null);
    if (!dated.some(row => isSameWorkerOfferOccurrence(expected, row.offer))) {
      setDatedOfferIssue({ kind: 'unavailable', message: 'This offer is no longer available. Nothing was declined.' });
      return;
    }
    const request = new AbortController();
    pendingOfferReview.current = request;
    setTermsConfirming(true);
    try {
      const list = await fetchShiftOffersService({ status: 'PENDING', offerIds: [expected.offerId], signal: request.signal });
      if (request.signal.aborted || !reviewIsCurrent()) return;
      if (list.length !== 1 || list[0].user !== Number(user?.id) || !isSameWorkerOfferOccurrence(expected, list[0])) {
        setDatedOfferIssue({ kind: 'changed', message: 'The offer’s date, time or rate changed. Nothing was declined. Check the latest details before responding.' });
        await loadOffers();
        return;
      }
      await declineShiftOfferService(expected.offerId);
      if (!request.signal.aborted && reviewIsCurrent()) await loadOffers();
    } catch (err) {
      if (!request.signal.aborted && reviewIsCurrent()) {
        if (offerNoLongerAvailable(err)) setDatedOfferIssue({ kind: 'unavailable', message: 'This offer is no longer available.' });
        else showError(errorMessage(err, 'Could not decline this offer.'));
      }
    } finally {
      if (pendingOfferReview.current === request) {
        pendingOfferReview.current = null;
        if (!request.signal.aborted) setTermsConfirming(false);
      }
    }
  };

  const handleConfirmOfferShift = async (targetShift: Shift) => {
    const list = (legacy.get(targetShift.id) ?? []).filter(
      (offer) => String(offer.status ?? '').toUpperCase() === 'PENDING'
    );
    await acceptOffers(list);
  };

  const handleConfirmOfferSlot = async (targetShift: Shift, slotId: number) => {
    const offer = (legacy.get(targetShift.id) ?? []).find((item) => {
      const raw = item.slot ?? (item as any).slotId ?? item.slotDetail?.id ?? null;
      const offerSlotId = Number(raw);
      return Number.isFinite(offerSlotId)
        && offerSlotId === slotId
        && String(item.status ?? '').toUpperCase() === 'PENDING';
    });
    if (!offer) return;
    await acceptOffers([offer]);
  };

  const handleApplySlots = async (shift: Shift, slotIds: number[]) => {
    if (!isVerified) {
      const msg = 'Verify your profile (email and mobile, plus AHPRA for pharmacists and interns) before applying for public shifts.';
      showError(msg);
      throw new Error(msg);
    }
    try {
      const uniqueSlotIds = Array.from(new Set(slotIds)).filter((slotId) => Number.isFinite(slotId));
      if (uniqueSlotIds.length === 0) return;
      await expressInterestInPublicShiftService({ shiftId: shift.id, slotIds: uniqueSlotIds } as any);
      setAppliedSlotIds((prev) => Array.from(new Set([...prev, ...uniqueSlotIds])));
    } catch (err) {
      console.error('Failed to express interest in slots', err);
      showError(errorMessage(err, 'Failed to express interest in the selected slots.'));
      throw err;
    }
  };

  const handleDeclineOfferShift = async (targetShift: Shift) => {
    const list = (legacy.get(targetShift.id) ?? []).filter(
      (offer) => String(offer.status ?? '').toUpperCase() === 'PENDING'
    );
    if (list.length === 0) return;
    await Promise.all(list.map((offer) => declineShiftOfferService(offer.id)));
    await loadOffers();
  };

  const renderContent = () => {
    if (boardTab === 'accepted') {
      return (
        <Box sx={{ px: { xs: 0, md: 0.75 } }}>
          {getSessionGeneration() !== reviewScope.generation && <Alert severity="info"
            action={<Button onClick={() => window.location.reload()}>Reload page</Button>}>
            Your sign-in changed. Reload this page to continue reviewing offers.
          </Alert>}
          <WorkerOfferRequirementsInbox />
          {datedOfferIssue && !offersLoadFailed && (
            <Alert ref={offerIssueHeading} tabIndex={-1} severity={datedOfferIssue.kind === 'setup' ? 'warning' : 'info'}
              sx={{ mb: 1.5, scrollMarginTop: { xs: '124px', sm: '100px' }, flexWrap: 'wrap', '& .MuiAlert-action': { pt: 0 } }}
              action={datedOfferIssue.kind === 'setup'
                ? <Button color="inherit" sx={{ minHeight: 44 }} onClick={() => navigate(workerOnboardingPath)}>Open private profile</Button>
                : <Button color="inherit" sx={{ minHeight: 44 }} disabled={offersLoading || termsConfirming} onClick={() => void refreshOffers()}>Refresh offers</Button>}>
              {datedOfferIssue.message}
            </Alert>
          )}
          {!reviewIsCurrent() ? null : offersLoading ? (
            <Typography role="status" color="text.secondary" sx={{ p: 1.5 }}>Loading offers…</Typography>
          ) : offersLoadFailed ? (
            <Alert severity="warning" sx={{ flexWrap: 'wrap', '& .MuiAlert-action': { pt: 0 } }}
              action={<Button color="inherit" sx={{ minHeight: 44 }} onClick={() => void refreshOffers()}>Try again</Button>}>
              Couldn’t load offers. Try again before responding.
            </Alert>
          ) : (
            <Stack spacing={2.5}>
              <DatedWorkerOffers rows={dated} busy={termsConfirming || !reviewIsCurrent()}
                onRefresh={() => void refreshOffers()} bookingHint="Look for booking confirmation before taking the shift."
                onConfirm={selection => void handleConfirmDated(selection)} onDecline={selection => void handleDeclineDated(selection)} />
              {offerShifts.length === 0 ? dated.length === 0 && (
                <Box>
                  <Typography variant="h6" gutterBottom>Offers</Typography>
                  <Typography color="text.secondary">You have no offers to respond to.</Typography>
                  <Button variant="outlined" onClick={() => handleBoardTabChange('browse')} sx={{ mt: 1, minHeight: 44 }}>
                    Browse shifts
                  </Button>
                </Box>
              ) : (
                <ShiftsBoard
                  title="Offers"
                  shifts={offerShifts}
                  loading={offersLoading}
                  onApplyAll={handleConfirmOfferShift}
                  onApplySlot={handleConfirmOfferSlot}
                  onSubmitCounterOffer={handleSubmitCounterOffer}
                  onRejectShift={handleDeclineOfferShift}
                  onRejectSlot={undefined}
                  enableSaved={false}
                  hideSaveToggle
                  hideFiltersAndSort
                  hideTabs
                  disableLocalPersistence
                  applyLabel="Confirm"                  readOnlyActions
                  disableActionGuards
                  actionDisabledGuard={(shift) =>
                    termsConfirming || !(legacy.get(shift.id) ?? []).some(
                      (offer) => String(offer.status ?? '').toUpperCase() === 'PENDING'
                    )
                  }
                  onRefresh={refreshOffers}
                  fallbackToAllShiftsWhenEmpty
                  showAllSlots
                />
              )}

              <AwaitingBookingReview offers={awaitingBookings} onChanged={loadOffers} scopeKey={offerReviewKey} />

              {payrollActivationOffers.length > 0 && (
                <Box>
                  <Typography variant="h6" fontWeight={800} gutterBottom>
                    Payroll setup for confirmed shifts
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                    These TFN shifts are already confirmed and remain timesheet-only until your private TFN/super setup is complete. The pharmacy never receives your TFN or super member number.
                  </Typography>
                  <Stack spacing={1.25}>
                    {payrollActivationOffers.map((offer) => {
                      const preview = offer.engagementTermsPreview;
                      const ready =
                        preview?.payrollSetupStatus === 'READY'
                        && !preview?.awardPayrollReviewRequired;
                      const missing = preview?.payrollMissingFields || [];
                      const shift = offer.shiftDetail as any;
                      const pharmacyName = preview?.pharmacyName || shift?.pharmacyDetail?.name || shift?.pharmacyName || 'Confirmed shift';
                      return (
                        <Paper key={offer.id} variant="outlined" sx={{ p: 1.5 }}>
                          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} alignItems={{ sm: 'center' }}>
                            <Box sx={{ flex: 1 }}>
                              <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mb: 0.75 }}>
                                <Chip size="small" label="TFN" color="primary" />
                                <Chip size="small" label={ready ? 'Ready for pharmacy activation' : 'Timesheet only · setup required'} color={ready ? 'success' : 'warning'} variant="outlined" />
                              </Stack>
                              <Typography fontWeight={800}>{pharmacyName}</Typography>
                              <Typography variant="body2" color="text.secondary">
                                {preview?.awardClassification ? `${preview.awardClassification.replaceAll('_', ' ')} · ` : ''}
                                {offer.settlementChannel === 'TIMESHEET_ONLY' ? 'Currently timesheet only' : offer.settlementChannel}
                              </Typography>
                              {missing.length > 0 && (
                                <Typography variant="caption" color="warning.main">
                                  Private setup needed: {missing.map((field) => field.replaceAll('_', ' ')).join(', ')}
                                </Typography>
                              )}
                              {preview?.awardPayrollReviewRequired && (
                                <Typography variant="caption" color="warning.main" display="block">
                                  Award/overtime review is required before payroll activation.
                                </Typography>
                              )}
                            </Box>
                            <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
                              {!ready && (
                                <Button variant="outlined" onClick={() => navigate(workerOnboardingPath)}>
                                  Complete private profile
                                </Button>
                              )}
                              <Typography variant="caption" color="text.secondary">Your pharmacy manager activates payroll after confirming the requirements.</Typography>
                            </Stack>
                          </Stack>
                        </Paper>
                      );
                    })}
                  </Stack>
                </Box>
              )}
            </Stack>
          )}
        </Box>
      );
    }

    if (boardTab === 'browse' || boardTab === 'saved' || boardTab === 'interested' || boardTab === 'rejected') {
      const slotFilterMode =
        boardTab === 'interested' ? 'interested' : boardTab === 'rejected' ? 'rejected' : 'all';
      // This entry's retry must show the current search, not results from its last successful search.
      const hideUnverifiedExplorerResults = (loading || boardLoadFailed) && user.role === 'EXPLORER'
        && location.pathname.replace(/\/$/, '').toLowerCase() === '/dashboard/explorer/shifts/public';
      return (
        <ShiftsBoard
          title="Public Shifts"
          boardLoadFailed={boardLoadFailed}
          emptyBoardSettings={availabilityPath ? {
            availability: () => navigate(availabilityPath),
            notifications: () => navigate('/dashboard/alerts/settings'),
          } : undefined}
          hideResultCount={hideUnverifiedExplorerResults}
          shifts={hideUnverifiedExplorerResults ? [] : shifts}
          loading={loading}
          useServerFiltering
          filters={filters}
          onFiltersChange={handleFiltersChange}
          totalCount={hideUnverifiedExplorerResults ? undefined : totalCount}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          savedShiftIds={Array.from(savedShiftIds)}
          onToggleSave={handleToggleSave}
          onApplyAll={handleApplyAll}
          onApplySlot={handleApplySlot}
          onApplySlots={handleApplySlots}
          onSubmitCounterOffer={handleSubmitCounterOffer}
          initialAppliedShiftIds={appliedShiftIds}
          initialAppliedSlotIds={appliedSlotIds}
          hideTabs
          activeTabOverride={boardTab === 'saved' ? 'saved' : 'browse'}
          onActiveTabChange={(tab) => handleBoardTabChange(tab)}
          onRefresh={() => loadShifts(debouncedFilters, page)}
          disableLocalPersistence
          slotFilterMode={slotFilterMode}
        />
      );
    }
  };

  return (
    <Box sx={workerBrowseLayoutSx}>
      <PageHeader title="Shift Centre" subtitle={STAFF_SECTION_COPY.public}>
        <StaffShiftCentreTabs value="public" compact />
      </PageHeader>

      <Box
        {...tabPanelProps('staff-shift-centre', 'public')}
        sx={{
          bgcolor: { xs: 'transparent', md: 'var(--ct-surface-bg)' },
          border: { xs: 0, md: '1px solid var(--ct-border-color)' },
          borderRadius: { md: 'var(--ct-card-radius)' },
        }}
      >
        {!hideTabs && (
          <Box sx={{ px: { xs: 0, md: 2.5 }, pt: { xs: 0, md: 2 } }}>
            <SegmentTabs mobileWrap mobileList label="Shift lists" idPrefix="public-shift-lists" value={boardTab as any}
              onChange={value => handleBoardTabChange(value as any)}
              tabs={[
                { value: 'browse', label: 'Browse' },
                { value: 'saved', label: `Saved (${savedShiftIds.size})` },
                { value: 'interested', label: 'Interested' },
                { value: 'rejected', label: 'Rejected' },
                { value: 'accepted', label: 'Offers' },
              ]} />
          </Box>
        )}
        <Box
          {...(!hideTabs ? tabPanelProps('public-shift-lists', boardTab) : {})}
          sx={{
            px: { xs: 0, md: 2.5 },
            pb: { xs: 2, md: 3 },
            pt: { xs: 1.5, md: 3 },
          }}
        >
          {renderContent()}
        </Box>
      </Box>

      <ShiftEngagementTermsDialog
        open={termsOffers.length > 0}
        offers={termsOffers}
        loading={termsConfirming}
        onClose={clearTerms}
        onConfirm={(payload) => acceptOffers(termsOffers, payload, termsOccurrence ?? undefined)}
        onOpenPaymentProfile={() => navigate(workerOnboardingPath)}
      />

      <Snackbar
        open={errorOpen}
        autoHideDuration={4000}
        onClose={handleCloseError}
        sx={{ zIndex: (theme) => theme.zIndex.modal + 2 }}
      >
        <Alert severity="error" onClose={handleCloseError} sx={{ width: '100%' }}>
          {error || 'Something went wrong. Please try again.'}
        </Alert>
      </Snackbar>
    </Box>
  );
}
