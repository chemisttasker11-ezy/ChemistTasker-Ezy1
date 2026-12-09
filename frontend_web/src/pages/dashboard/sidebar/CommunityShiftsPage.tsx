import { AwaitingBookingReview } from './AwaitingBookingReview';
import { WorkerOfferRequirementsInbox } from '../../../features/offers/OfferRequirements';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Typography, Box, Paper, Stack, alpha, useTheme } from '@mui/material';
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
  PaginatedResponse,
  deleteSavedShift,
  fetchShiftOffersService,
  expressInterestInCommunityShiftService,
  fetchCommunityShifts,
  fetchSavedShifts,
  fetchShiftInterests,
  fetchShiftRejections,
  acceptShiftOfferService,
  declineShiftOfferService,
  rejectCommunityShiftService,
  saveShift,
} from '@chemisttasker/shared-core';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import { getSessionGeneration, watchSession } from '../../../../landing_next/shared/browser-session';
import { submitCounterOfferDirect } from './ShiftsBoard/utils/submitCounterOffer';
import ShiftEngagementTermsDialog from './ShiftsBoard/components/ShiftEngagementTermsDialog';
import type { ShiftOfferAcceptancePayload } from '@chemisttasker/shared-core';
import PageHeader from "../../../components/ui/PageHeader";
import DashboardContentState from "../../../components/dashboard/DashboardContentState";
import { WorkerShiftRecoveryContext } from "../../../layouts/dashboardShell/WorkerShiftRecoveryContext";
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

type CommunityShiftsPageProps = {
  activeTabOverride?: 'browse' | 'saved' | 'interested' | 'rejected' | 'accepted';
  onActiveTabChange?: (tab: 'browse' | 'saved' | 'interested' | 'rejected' | 'accepted') => void;
  hideTabs?: boolean;
};

const rejectSlotIdsWithBatchFallback = async (shiftId: number, slotIds: number[]) => {
  const uniqueSlotIds = Array.from(new Set(slotIds)).filter((slotId) => Number.isFinite(slotId));
  if (uniqueSlotIds.length === 0) return;
  await rejectCommunityShiftService({ shiftId, slotIds: uniqueSlotIds } as any);
};

function selectedManagerCommunitySite(pathname: string, search: string) {
  if (!/^\/dashboard\/(?:owner|organization)\/shifts\/community\/?$/i.test(pathname)) return null;
  const params = new URLSearchParams(search);
  const workspace = params.getAll('workspace');
  const pharmacies = params.getAll('pharmacy_id');
  if (workspace.length !== 1 || workspace[0] !== 'internal' || pharmacies.length !== 1
      || !/^[1-9]\d*$/.test(pharmacies[0])) return null;
  const siteId = Number(pharmacies[0]);
  return Number.isSafeInteger(siteId) ? siteId : null;
}

export default function CommunityShiftsPage({
  activeTabOverride,
  onActiveTabChange,
  hideTabs,
}: CommunityShiftsPageProps = {}) {
  const auth = useAuth();
  const workerShiftRecovery = useContext(WorkerShiftRecoveryContext);
  const user = auth?.user;
  if (!user) return null;
  const { workspace, canUseInternal, selectedPharmacyId } = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();
  const availabilityPath = workerAvailabilityPath(user.role, auth?.activePersona, location.pathname);
  const theme = useTheme();
  const queryTab = useMemo(() => new URLSearchParams(location.search).get('tab'), [location.search]);

  // A selected-site link can mount before the dashboard applies its existing context.
  // Do not request or show an aggregate in that gap, and never use the URL as API authority.
  const requestedManagerSite = useMemo(
    () => selectedManagerCommunitySite(location.pathname, location.search),
    [location.pathname, location.search]
  );
  const managerScopePending = requestedManagerSite !== null
    && (!canUseInternal || workspace !== 'internal' || selectedPharmacyId !== requestedManagerSite);
  const managerOverviewHref = /^\/dashboard\/organization\//i.test(location.pathname)
    ? '/dashboard/organization/overview' : '/dashboard/owner/overview';

  const [shifts, setShifts] = useState<Shift[]>([]);
  const latestResultsRequest = useRef(0);
  useEffect(() => () => { latestResultsRequest.current += 1; }, []);
  const [loading, setLoading] = useState(true);
  const [boardLoadFailed, setBoardLoadFailed] = useState(false);
  const [deniedBoardScope, setDeniedBoardScope] = useState<string | null>(null);
  const deniedBoardScopeRef = useRef<string | null>(null);
  const hasScopedWorkerRecovery = workerShiftRecovery !== null
    && /^\/dashboard\/(pharmacist|otherstaff)\/shifts\/community\/?$/.test(location.pathname);
  const boardReadScope = JSON.stringify([user.id, auth?.activePersona, workspace, selectedPharmacyId, getSessionGeneration(), location.pathname]);
  const boardReadScopeRef = useRef(boardReadScope);
  boardReadScopeRef.current = boardReadScope;
  const boardAccessDenied = hasScopedWorkerRecovery && deniedBoardScope === boardReadScope;
  const [error, setError] = useState<string | null>(null);
  const [appliedShiftIds, setAppliedShiftIds] = useState<number[]>([]);
  const [appliedSlotIds, setAppliedSlotIds] = useState<number[]>([]);
  const [rejectedShiftIds, setRejectedShiftIds] = useState<number[]>([]);
  const [rejectedSlotIds, setRejectedSlotIds] = useState<number[]>([]);
  const [filters, setFilters] = useState<FilterConfig>(DEFAULT_FILTERS);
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
  const [offersLoading, setOffersLoading] = useState(false);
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
    const stop = watchSession(() => {
      if (!reviewIsCurrent()) {
        pendingOfferReview.current?.abort();
        setTermsOffers([]);
        setTermsOccurrence(null);
        setTermsConfirming(false);
      }
    });
    return () => { reviewScope.live = false; pendingOfferReview.current?.abort(); stop(); };
  }, [offerReviewKey]);
  const showError = (message: string) =>
    setError(message && message.trim().length > 0 ? message : 'Something went wrong. Please try again.');
  const errorMessage = (err: unknown, fallback: string) =>
    err instanceof Error && err.message.trim().length > 0 ? err.message : fallback;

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

  const offerShifts = useMemo(
    () =>
      Array.from(legacy.entries())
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
        .filter(Boolean) as Shift[],
    [legacy]
  );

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

  useEffect(() => {
    if (!user) return;
    if (user.role !== 'PHARMACIST' && user.role !== 'OTHER_STAFF') return;
    const isInternal = workspace === 'internal';
    const isOnCommunity =
      location.pathname.includes('/dashboard/pharmacist/shifts/community') ||
      location.pathname.includes('/dashboard/otherstaff/shifts/community');
    if (!isInternal && isOnCommunity) {
      const target = location.pathname.includes('/dashboard/pharmacist')
        ? '/dashboard/pharmacist/shifts/public'
        : '/dashboard/otherstaff/shifts/public';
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
          if (entry.id) map.set(entry.shift, entry.id);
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
      if (managerScopePending || (hasScopedWorkerRecovery && deniedBoardScopeRef.current === boardReadScope)) return;
      const requestId = ++latestResultsRequest.current;
      const generation = getSessionGeneration();
      const current = () => requestId === latestResultsRequest.current && boardReadScopeRef.current === boardReadScope
        && generation === getSessionGeneration();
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
          pharmacyId: workspace === 'internal' && selectedPharmacyId ? selectedPharmacyId : undefined,
        };

        const communityRequest = fetchCommunityShifts(apiFilters) as Promise<PaginatedResponse<Shift>>;
        // Keep sibling reads concurrent, but only the actual collection can
        // deny this board. Their rejected promises must not mask its result.
        const siblingReads = Promise.allSettled([
          fetchShiftInterests({ userId: user.id }),
          fetchShiftRejections({ userId: user.id }),
        ]);
        let communityShifts: PaginatedResponse<Shift>;
        try {
          communityShifts = await communityRequest;
        } catch (cause) {
          if (!current()) return;
          if (!hasScopedWorkerRecovery || (cause as { status?: number } | null)?.status !== 403) throw cause;
          deniedBoardScopeRef.current = boardReadScope;
          setDeniedBoardScope(boardReadScope);
          setShifts([]);
          setTotalCount(undefined);
          setAppliedShiftIds([]);
          setAppliedSlotIds([]);
          setRejectedShiftIds([]);
          setRejectedSlotIds([]);
          return;
        }
        const [interestResult, rejectionResult] = await siblingReads;
        if (!current()) return;
        if (interestResult.status === 'rejected') throw interestResult.reason;
        if (rejectionResult.status === 'rejected') throw rejectionResult.reason;
        const interests = interestResult.value;
        const rejections = rejectionResult.value;

        const available = (communityShifts.results ?? []).filter((shift: Shift) => {
          const slots = shift.slots ?? [];
          if (slots.length === 0) return true;
          const assignedSlotCount = shift.slotAssignments?.length ?? 0;
          return assignedSlotCount < slots.length;
        });

        setShifts(available);
        setTotalCount(communityShifts.count);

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

        const nextRejectedShiftIds = new Set<number>();
        const nextRejectedSlotIds = new Set<number>();
        (rejections || []).forEach((rejection: any) => {
          if (rejection.slotId != null) {
            nextRejectedSlotIds.add(rejection.slotId);
          } else if (typeof rejection.shift === 'number') {
            nextRejectedShiftIds.add(rejection.shift);
          }
        });
        setRejectedShiftIds(Array.from(nextRejectedShiftIds));
        setRejectedSlotIds(Array.from(nextRejectedSlotIds));
      } catch (err) {
        if (!current()) return;
        console.error('Failed to load community shifts', err);
        setBoardLoadFailed(true);
        setError('Failed to load community shifts.');
      } finally {
        if (current()) setLoading(false);
      }
    },
    [boardReadScope, hasScopedWorkerRecovery, managerScopePending, selectedPharmacyId, user.id, workspace]
  );

  useEffect(() => {
    loadSaved();
  }, [loadSaved]);

  useEffect(() => {
    loadShifts(filters, page);
  }, [filters, page, loadShifts]);

  const handleApplyAll = async (shift: Shift) => {
    try {
      if (shift.singleUserOnly) {
        await expressInterestInCommunityShiftService({ shiftId: shift.id, slotId: null });
        setAppliedShiftIds((prev) => Array.from(new Set([...prev, shift.id])));
        return;
      }

      const slots = shift.slots ?? [];
      await expressInterestInCommunityShiftService({ shiftId: shift.id, slotIds: slots.map((slot) => slot.id) } as any);
      setAppliedSlotIds((prev) => Array.from(new Set([...prev, ...slots.map((slot) => slot.id)])));
    } catch (err) {
      console.error('Failed to express interest', err);
      showError(errorMessage(err, 'Failed to express interest in this shift.'));
      throw err;
    }
  };

  const handleApplySlot = async (shift: Shift, slotId: number) => {
    try {
      await expressInterestInCommunityShiftService({ shiftId: shift.id, slotId });
      setAppliedSlotIds((prev) => Array.from(new Set([...prev, slotId])));
    } catch (err) {
      console.error('Failed to express interest in slot', err);
      showError(errorMessage(err, 'Failed to express interest in this slot.'));
      throw err;
    }
  };

  const handleRejectShift = async (shift: Shift) => {
    try {
      if (shift.singleUserOnly) {
        await rejectCommunityShiftService({ shiftId: shift.id, slotId: null });
    } else {
      const slots = shift.slots ?? [];
      await rejectSlotIdsWithBatchFallback(shift.id, slots.map((slot) => slot.id));
    }
    } catch (err) {
      console.error('Failed to reject shift', err);
      setError('Failed to reject this shift.');
      throw err;
    }
  };

  const handleRejectSlot = async (shift: Shift, slotId: number) => {
    try {
      await rejectCommunityShiftService({ shiftId: shift.id, slotId });
    } catch (err) {
      console.error('Failed to reject slot', err);
      setError('Failed to reject this slot.');
      throw err;
    }
  };

  const handleApplySlots = async (shift: Shift, slotIds: number[]) => {
    try {
      const uniqueSlotIds = Array.from(new Set(slotIds)).filter((slotId) => Number.isFinite(slotId));
      if (uniqueSlotIds.length === 0) return;
      await expressInterestInCommunityShiftService({ shiftId: shift.id, slotIds: uniqueSlotIds } as any);
      setAppliedSlotIds((prev) => Array.from(new Set([...prev, ...uniqueSlotIds])));
    } catch (err) {
      console.error('Failed to express interest in slots', err);
      showError(errorMessage(err, 'Failed to express interest in the selected slots.'));
      throw err;
    }
  };

  const handleRejectSlots = async (shift: Shift, slotIds: number[]) => {
    try {
      await rejectSlotIdsWithBatchFallback(shift.id, slotIds);
    } catch (err) {
      console.error('Failed to reject slots', err);
      setError('Failed to reject the selected slots.');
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
        setError('Failed to unsave this shift.');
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
      setError('Failed to save this shift.');
    }
  };

  const handleFiltersChange = (nextFilters: FilterConfig) => {
    setFilters(nextFilters);
    setPage(1);
  };

  const handleSubmitCounterOffer = async (payload: ShiftCounterOfferPayload) => {
    try {
      await submitCounterOfferDirect(payload);
    } catch (err) {
      console.error('Failed to submit counter offer', err);
      throw new Error(errorMessage(err, 'Failed to submit counter offer.'));
    }
  };

  const handleBoardTabChange = (tab: 'browse' | 'saved' | 'interested' | 'rejected' | 'accepted') => {
    setBoardTab(tab);
    onActiveTabChange?.(tab);
  };

  const loadOffers = useCallback(async () => {
    setOffersLoading(true);
    try {
      const [pending, awaiting] = await Promise.all([
        fetchShiftOffersService({ status: 'PENDING' }),
        fetchShiftOffersService({ status: 'ACCEPTED_AWAITING_PAYMENT' }),
      ]);
      setAwaitingBookings(awaiting.filter((offer) => offer.shiftDetail?.visibility !== 'PLATFORM'));
      setOffers(pending as ShiftOffer[]);
    } catch (err) {
      console.error('Failed to load offers', err);
      showError('Failed to load offers.');
    } finally {
      setOffersLoading(false);
    }
  }, []);

  useEffect(() => {
    if (boardTab === 'accepted') {
      loadOffers();
    }
  }, [boardTab, loadOffers]);

  const refreshDatedOffer = async (offerId: number) => {
    const current = dated.find(row => row.offer.id === offerId && !row.occurrence);
    if (!current || !reviewIsCurrent() || termsConfirming ||
        (pendingOfferReview.current && !pendingOfferReview.current.signal.aborted)) return;
    const request = new AbortController();
    pendingOfferReview.current = request;
    setTermsConfirming(true);
    try {
      const [latest] = await fetchShiftOffersService({ status: 'PENDING', offerIds: [offerId], signal: request.signal });
      if (request.signal.aborted || !reviewIsCurrent()) return;
      if (!latest || latest.id !== offerId || latest.status !== 'PENDING' ||
          latest.user !== Number(user.id) || latest.shift !== current.shift.id ||
          latest.shiftDetail?.id !== current.shift.id) {
        showError('This offer is no longer available to review.');
        return;
      }
      setOffers(previous => previous.map(offer => offer.id === offerId ? latest : offer));
    } catch {
      if (!request.signal.aborted && reviewIsCurrent()) showError('Could not refresh this offer. Please try again.');
    } finally {
      if (pendingOfferReview.current === request) {
        pendingOfferReview.current = null;
        if (!request.signal.aborted && reviewIsCurrent()) setTermsConfirming(false);
      }
    }
  };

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
      } catch {
        if (!request.signal.aborted) showError('Could not refresh this offer. Please try again.');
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
        showError('The offered date, time or rate changed. Refresh Offers and check the new details before confirming.');
        await loadOffers();
        return;
      }
      if (expected && payload && (!reviewedVersion || list[0].engagementTermsPreview?.termsVersion !== reviewedVersion)) {
        clearTerms();
        showError('The shift terms changed. Reopen this offer and review the updated details.');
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
        showError('This offer cannot be confirmed until the required onboarding/payment details are completed.');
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
        showError('Shift engagement terms changed. Please reopen the offer and review the updated terms.');
        return;
      }
      showError(errorMessage(err, 'Failed to confirm the shift offer.'));
      throw err;
    } finally {
      if (reviewIsCurrent()) setTermsConfirming(false);
    }
  };

  const handleConfirmDated = async (expected: WorkerOfferOccurrence) => {
    if (boardTab !== 'accepted' || termsConfirming) return;
    const selected = dated.find(row => isSameWorkerOfferOccurrence(expected, row.offer));
    if (!selected) {
      showError('This offer is no longer available. Refresh Offers.');
      return;
    }
    try {
      await acceptOffers([selected.offer], undefined, expected);
    } catch {
      // acceptOffers has already displayed the failure.
    }
  };

  const handleDeclineDated = async (expected: WorkerOfferOccurrence) => {
    if (boardTab !== 'accepted' || termsConfirming ||
        (pendingOfferReview.current && !pendingOfferReview.current.signal.aborted)) return;
    if (!dated.some(row => isSameWorkerOfferOccurrence(expected, row.offer))) {
      showError('This offer is no longer available. Refresh Offers.');
      return;
    }
    const request = new AbortController();
    pendingOfferReview.current = request;
    setTermsConfirming(true);
    try {
      const list = await fetchShiftOffersService({ status: 'PENDING', offerIds: [expected.offerId], signal: request.signal });
      if (request.signal.aborted) return;
      if (list.length !== 1 || list[0].user !== Number(user?.id) || !isSameWorkerOfferOccurrence(expected, list[0])) {
        showError('The offered date, time or rate changed. Refresh Offers and check the new details before declining.');
        await loadOffers();
        return;
      }
      await declineShiftOfferService(expected.offerId);
      if (!request.signal.aborted) await loadOffers();
    } catch (err) {
      if (!request.signal.aborted) showError(errorMessage(err, 'Could not decline this offer.'));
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

  const handleDeclineOfferShift = async (targetShift: Shift) => {
    const list = (legacy.get(targetShift.id) ?? []).filter(
      (offer) => String(offer.status ?? '').toUpperCase() === 'PENDING'
    );
    if (list.length === 0) return;
    await Promise.all(list.map((offer) => declineShiftOfferService(offer.id)));
    await loadOffers();
  };

  return (
    <Box sx={workerBrowseLayoutSx}>
      <PageHeader title="Shift Centre" subtitle={STAFF_SECTION_COPY.community}>
        <StaffShiftCentreTabs value="community" compact />
      </PageHeader>

      {error && (
        <Typography color="error" sx={{ px: { xs: 2, lg: 3 }, py: 1 }}>
          {error}
        </Typography>
      )}

      <Box
        {...tabPanelProps('staff-shift-centre', 'community')}
        sx={{
          bgcolor: { xs: 'transparent', md: 'var(--ct-surface-bg)' },
          border: { xs: 0, md: '1px solid var(--ct-border-color)' },
          borderRadius: { md: 'var(--ct-card-radius)' },
        }}
      >
        {!managerScopePending && !boardAccessDenied && !hideTabs && (
          <Box sx={{ px: { xs: 0, md: 2.5 }, pt: { xs: 0, md: 2 } }}>
            <SegmentTabs mobileWrap mobileList label="Shift lists" idPrefix="community-shift-lists" value={boardTab as any}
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
          {...(!hideTabs ? tabPanelProps('community-shift-lists', boardTab) : {})}
          sx={{
            px: { xs: 0, md: 2.5 },
            pb: { xs: 2, md: 3 },
            pt: { xs: 1.5, md: 3 },
          }}
        >
          {managerScopePending ? (
            <DashboardContentState kind="empty" title="We haven’t confirmed this pharmacy"
              description="Go back to your dashboard to choose an available pharmacy."
              actionLabel="Back to dashboard" onAction={() => navigate(managerOverviewHref)} />
          ) : boardAccessDenied && workerShiftRecovery ? (
            <DashboardContentState kind="error" title="Community shifts aren’t available here"
              description={workerShiftRecovery.openPlatform
                ? 'Your account can’t open this Community view. You can still browse Public shifts.'
                : 'Your account can’t open this Community view. Return to your dashboard.'}
              actionLabel={workerShiftRecovery.openPlatform ? 'Open Public shifts' : 'Back to dashboard'}
              onAction={workerShiftRecovery.openPlatform ?? workerShiftRecovery.backToDashboard}
              stableActionFocus />
          ) : boardTab === 'accepted' ? (
            <Paper
              elevation={0}
              sx={{
                p: { xs: 3, md: 4 },
                borderRadius: 3,
                border: `1px dashed ${alpha(theme.palette.divider, 0.8)}`,
              }}
            >
          {getSessionGeneration() !== reviewScope.generation && <Alert severity="info"
            action={<Button onClick={() => window.location.reload()}>Reload page</Button>}>
            Your sign-in changed. Reload this page to continue reviewing offers.
          </Alert>}
          <WorkerOfferRequirementsInbox />
              {!offersLoading && <AwaitingBookingReview offers={awaitingBookings} onChanged={loadOffers} scopeKey={offerReviewKey} />}
              {!offersLoading && <DatedWorkerOffers rows={dated} busy={termsConfirming || !reviewIsCurrent()}
                onRefreshOffer={id => void refreshDatedOffer(id)}
                onConfirm={selection => void handleConfirmDated(selection)} onDecline={selection => void handleDeclineDated(selection)} />}
              {offersLoading ? (
                <Typography color="text.secondary">Loading offers...</Typography>
              ) : offerShifts.length === 0 ? dated.length === 0 && (
                <>
                  <Typography variant="h6" gutterBottom>
                    Offers
                  </Typography>
                  <Typography color="text.secondary">No offers yet.</Typography>
                </>
              ) : (
                <Stack spacing={2}>
                  <ShiftsBoard
                    title="Offers"
                    shifts={offerShifts}
                    loading={offersLoading}
                    onApplyAll={handleConfirmOfferShift}
                    onApplySlot={handleConfirmOfferShift}
                    onSubmitCounterOffer={handleSubmitCounterOffer}
                    onRejectShift={handleDeclineOfferShift}
                    onRejectSlot={undefined}
                    enableSaved={false}
                    hideSaveToggle
                    hideFiltersAndSort
                    hideTabs
                    disableLocalPersistence
                    applyLabel="Confirm"                    readOnlyActions
                    disableSlotActions
                    disableActionGuards
                    actionDisabledGuard={(shift) =>
                      termsConfirming || !(legacy.get(shift.id) ?? []).some(
                        (offer) => String(offer.status ?? '').toUpperCase() === 'PENDING'
                      )
                    }
                    onRefresh={loadOffers}
                    fallbackToAllShiftsWhenEmpty
                    showAllSlots
                  />
                </Stack>
              )}
            </Paper>
          ) : boardTab === 'browse' || boardTab === 'saved' || boardTab === 'interested' || boardTab === 'rejected' ? (
            (() => {
              const slotFilterMode =
                boardTab === 'interested' ? 'interested' : boardTab === 'rejected' ? 'rejected' : 'all';
              return (
            <ShiftsBoard
              title="Community Shifts"
          boardLoadFailed={boardLoadFailed}
          emptyBoardSettings={availabilityPath ? {
            availability: () => navigate(availabilityPath),
            notifications: () => navigate('/dashboard/alerts/settings'),
          } : undefined}
              shifts={shifts}
              loading={loading}
              useServerFiltering
              filters={filters}
              onFiltersChange={handleFiltersChange}
              totalCount={totalCount}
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
              onRejectShift={handleRejectShift}
              onRejectSlot={handleRejectSlot}
              onRejectSlots={handleRejectSlots}
              initialRejectedShiftIds={rejectedShiftIds}
              initialRejectedSlotIds={rejectedSlotIds}
              hideTabs
              activeTabOverride={boardTab === 'saved' ? 'saved' : 'browse'}
              onActiveTabChange={(tab) => handleBoardTabChange(tab)}
              onRefresh={() => loadShifts(filters, page)}
              slotFilterMode={slotFilterMode}
            />
              );
            })()
          ) : null}
        </Box>
      </Box>

      <ShiftEngagementTermsDialog
        open={!boardAccessDenied && termsOffers.length > 0}
        offers={termsOffers}
        loading={termsConfirming}
        onClose={clearTerms}
        onConfirm={(payload) => acceptOffers(termsOffers, payload, termsOccurrence ?? undefined)}
      />
    </Box>
  );
}
