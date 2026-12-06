// PublicShiftsView - Mobile implementation using ShiftsBoard
// Mirrors web logic for filters, pagination, and verification gating

import { AwaitingBookingReview } from './AwaitingBookingReview';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { shiftPersonaFromRole, type ShiftPersona } from './shiftSurface';
import { Animated, ScrollView, StyleSheet, View } from 'react-native';
import { Portal, Snackbar, Text } from 'react-native-paper';
import {
    Shift,
    ShiftCounterOfferPayload,
    ShiftInterest,
    ShiftOffer,
    PaginatedResponse,
    deleteSavedShift,
    fetchShiftOffersService,
    expressInterestInPublicShiftService,
    fetchPublicShifts,
    fetchSavedShifts,
    fetchShiftInterests,
    acceptShiftOfferService,
    declineShiftOfferService,
    saveShift,
    submitShiftCounterOfferService,
    getOnboardingDetail,
} from '@chemisttasker/shared-core';
import { useAuth } from '@/context/AuthContext';
import { Button as KitButton, ContentState, Pill } from '@/components/ui';
import { colors, font, radius, space, type } from '@/constants/tokens';
import { useShiftSurface } from './useShiftSurface';
import { PUBLIC_APPLICATION_ROLE_REASON, PUBLIC_COUNTER_OFFER_ROLE_REASON, publicApplicationRoleReason } from './publicApplicationEligibility';
import ShiftsBoard from './ShiftsBoard';
import { BoardTabs } from './ShiftsBoard/components/BoardTabs';
import type { FilterConfig } from './ShiftsBoard/types';
import ShiftEngagementTermsDialog from './ShiftsBoard/components/ShiftEngagementTermsDialog';
import {
    TermsAcceptanceState,
    createTermsAcceptanceState,
    dismissTermsAcceptance,
    dropCachedOfferPreviews,
    isTermsChangedError,
    isTermsDialogVisible,
    narrowSelectedOffers,
    selectOffersForTerms,
    transitionReloadFailure,
    transitionReloadStart,
    transitionReloadSuccess,
    transitionTermsChanged,
} from './workerShiftDetailLogic';
import { currentCancellationTerms } from './cancellation-policy-review';
import { useOfferReviewScope } from './useOfferReviewScope';
import type { ShiftOfferAcceptancePayload } from '@chemisttasker/shared-core';

type PublicShiftsViewProps = {
    activeTabOverride?: 'browse' | 'saved' | 'interested' | 'rejected' | 'accepted';
    onActiveTabChange?: (tab: 'browse' | 'saved' | 'interested' | 'rejected' | 'accepted') => void;
    hideTabs?: boolean;
    onScroll?: (event: any) => void;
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

const rememberRoleEligibility = (denials: Set<number>, shift: Shift | undefined) => {
    if (shift?.canApply === false) denials.add(shift.id);
    else if (shift?.canApply === true) denials.delete(shift.id);
};

const coerceVerified = (value: any) => {
    if (value === true || value === 'true' || value === 'True') return true;
    if (value === 1 || value === '1') return true;
    return false;
};

/** Waits for the workspace policy (never a "switching" spinner) and starts a clean board for each scope. */
export default function PublicShiftsView(props: PublicShiftsViewProps = {}) {
    const surface = useShiftSurface();
    if (!surface.ready) return <ContentState kind="loading" style={styles.state} />;
    return <PublicShiftsBoard key={surface.scopeKey} {...props} scopeKey={surface.scopeKey} workerPersona={surface.persona} />;
}

function PublicShiftsBoard({
    activeTabOverride,
    onActiveTabChange,
    hideTabs,
    onScroll,
    scopeKey,
    workerPersona,
}: PublicShiftsViewProps & { scopeKey: string; workerPersona?: ShiftPersona | null }) {
    const scrollY = useRef(new Animated.Value(0)).current;
    const { user } = useAuth();
    const router = useRouter();
    const workerPaymentPath =
        user?.role === 'PHARMACIST'
            ? '/pharmacist/profile-payment'
            : user?.role === 'OTHER_STAFF'
                ? '/otherstaff/profile-payment'
                : null;
    const userId = user?.id;
    const settingsPersona = userId != null && workerPersona === shiftPersonaFromRole(user?.role)
        && (workerPersona === 'pharmacist' || workerPersona === 'otherstaff' || workerPersona === 'explorer')
        ? workerPersona : null;
    // Only the latest request writes state: a slow page or filter response never replaces a newer one.
    const generation = useRef(0);
    const offersGeneration = useRef(0);
    // Keep the latest explicit eligibility across pages for a counter offer already open.
    const ineligibleShiftIds = useRef(new Set<number>());
    const ineligibleOfferShiftIds = useRef(new Set<number>());

    const initialVerified =
        coerceVerified((user as any)?.verified) ||
        coerceVerified((user as any)?.pharmacist_profile?.verified) ||
        coerceVerified((user as any)?.other_staff_profile?.verified);
    const [isVerified, setIsVerified] = useState<boolean>(initialVerified);

    const [shifts, setShifts] = useState<Shift[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [errorOpen, setErrorOpen] = useState(false);
    const [appliedShiftIds, setAppliedShiftIds] = useState<number[]>([]);
    const [appliedSlotIds, setAppliedSlotIds] = useState<number[]>([]);
    const [filters, setFilters] = useState<FilterConfig>(DEFAULT_FILTERS);
    const [debouncedFilters, setDebouncedFilters] = useState<FilterConfig>(DEFAULT_FILTERS);
    const [page, setPage] = useState(1);
    const pageSize = 10;
    const [totalCount, setTotalCount] = useState<number | undefined>(undefined);
    const [pageExclusions, setPageExclusions] = useState(0);
    const [savedShiftIds, setSavedShiftIds] = useState<Set<number>>(new Set());
    const [savedMap, setSavedMap] = useState<Map<number, number>>(new Map());
    const [boardTab, setBoardTab] = useState<'browse' | 'saved' | 'interested' | 'rejected' | 'accepted'>(
        activeTabOverride ?? 'browse'
    );
    const [offers, setOffers] = useState<ShiftOffer[]>([]);
    const [awaitingBookings, setAwaitingBookings] = useState<ShiftOffer[]>([]);
    const [payrollActivationOffers, setPayrollActivationOffers] = useState<ShiftOffer[]>([]);
    const [offersLoading, setOffersLoading] = useState(false);
    const [offersError, setOffersError] = useState(false);
    const [termsState, setTermsState] = useState<TermsAcceptanceState>(() => createTermsAcceptanceState());
    const [termsConfirming, setTermsConfirming] = useState(false);
    const review = useOfferReviewScope(String(userId ?? 'anonymous') + ':' + scopeKey);
    const reviewOwner = useRef<typeof review.current | null>(null);
    const awaitingOfferScope = useRef<typeof review.current | null>(null);
    const latestTerms = useRef(termsState);
    latestTerms.current = termsState;
    const pendingOfferReview = useRef<AbortController | null>(null);
    const acceptingTerms = useRef(false);
    useEffect(() => {
        reviewOwner.current = null;
        setTermsState(createTermsAcceptanceState());
        setTermsConfirming(false);
        return () => pendingOfferReview.current?.abort();
    }, [review.current]);

    useEffect(() => {
        if (activeTabOverride) {
            setBoardTab(activeTabOverride);
        }
    }, [activeTabOverride]);

    const showError = (message: string) => {
        const msg = message && message.trim().length > 0 ? message : 'Something went wrong. Please try again.';
        setError(msg);
        setErrorOpen(true);
    };
    const errorMessage = (err: unknown, fallback: string) =>
        err instanceof Error && err.message.trim().length > 0 ? err.message : fallback;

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
            if (!userId) return;
            const request = ++generation.current;
            setLoading(true);
            setLoadError(false);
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
                    fetchShiftInterests({ userId }),
                ]);
                if (request !== generation.current) return;

                const results = publicShifts.results ?? [];
                results.forEach((shift) => rememberRoleEligibility(ineligibleShiftIds.current, shift));
                const available = results.filter((shift: Shift) => {
                    const slots = shift.slots ?? [];
                    if (slots.length === 0) return true;
                    const assignedSlotCount = shift.slotAssignments?.length ?? 0;
                    return assignedSlotCount < slots.length;
                });

                setShifts((prev) => (prev.length === 0 && available.length === 0 ? prev : available));
                setTotalCount(publicShifts.count);
                setPageExclusions(results.length - available.length);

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
                if (request !== generation.current) return;
                console.error('Failed to load public shifts', err);
                setLoadError(true);
            } finally {
                if (request === generation.current) setLoading(false);
            }
        },
        [userId]
    );

    useEffect(() => {
        if (!userId) return;
        loadSaved();
    }, [loadSaved, userId]);

    useEffect(() => {
        // Identity changes revoke the previous worker's verification and cached offers immediately.
        let current = true;
        setIsVerified(false);
        setOffers([]);
        setPayrollActivationOffers([]);
        const fetchVerification = async () => {
            try {
                if (!user) return;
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
                if (current) setIsVerified(coerceVerified(verifiedFlag));
            } catch (err) {
                if (current) console.warn('Failed to fetch onboarding verification', err);
            }
        };
        void fetchVerification();
        return () => { current = false; };
    }, [user?.id, user?.role]);

    useEffect(() => {
        const handle = setTimeout(() => setDebouncedFilters(filters), 350);
        return () => clearTimeout(handle);
    }, [filters]);

    useEffect(() => {
        if (!userId) return;
        loadShifts(debouncedFilters, page);
    }, [debouncedFilters, page, loadShifts, userId]);

    const guardVerified = () => {
        if (isVerified) return true;
        const msg = 'Verify your profile (email and mobile, plus AHPRA for pharmacists and interns) before applying for public shifts.';
        showError(msg);
        return false;
    };

    const hasRoleDenial = (shiftId: number) =>
        ineligibleShiftIds.current.has(shiftId) || ineligibleOfferShiftIds.current.has(shiftId);
    const applicationUnavailableReason = (shift: Shift) =>
        hasRoleDenial(shift.id) ? PUBLIC_APPLICATION_ROLE_REASON : publicApplicationRoleReason(shift);
    const requireApplicationRole = (reason: string | undefined) => {
        if (!reason) return;
        showError(reason);
        throw new Error(reason);
    };

    const handleApplyAll = async (shift: Shift) => {
        requireApplicationRole(applicationUnavailableReason(shift));
        if (!guardVerified()) {
            throw new Error('Not verified');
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
        requireApplicationRole(applicationUnavailableReason(shift));
        if (!guardVerified()) {
            throw new Error('Not verified');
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

    const handleSubmitCounterOffer = async (payload: ShiftCounterOfferPayload, key?: string) => {
        if (!guardVerified()) {
            throw new Error('Verify your profile (email and mobile, plus AHPRA for pharmacists and interns) before applying for public shifts.');
        }
        try {
            return await submitShiftCounterOfferService(payload, key);
        } catch (err) {
            console.error('Failed to submit counter offer', err);
            throw err;
        }
    };

    const offerCounterUnavailableReason = (shift: Shift) =>
        hasRoleDenial(shift.id) || publicApplicationRoleReason(shift) ? PUBLIC_COUNTER_OFFER_ROLE_REASON : undefined;
    const handleSubmitPublicCounterOffer = async (payload: ShiftCounterOfferPayload, key?: string) => {
        requireApplicationRole(hasRoleDenial(payload.shiftId) ? PUBLIC_APPLICATION_ROLE_REASON : undefined);
        return handleSubmitCounterOffer(payload, key);
    };
    const handleSubmitOfferTabCounterOffer = async (payload: ShiftCounterOfferPayload, key?: string) => {
        requireApplicationRole(hasRoleDenial(payload.shiftId) ? PUBLIC_COUNTER_OFFER_ROLE_REASON : undefined);
        return handleSubmitCounterOffer(payload, key);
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
            const created: any = await saveShift(shiftId);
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

    const handleBoardTabChange = (tab: 'browse' | 'saved' | 'interested' | 'rejected' | 'accepted') => {
        setBoardTab(tab);
        onActiveTabChange?.(tab);
    };

    const loadOffers = useCallback(async () => {
        if (!review.owns()) return false;
        const request = ++offersGeneration.current;
        setOffersLoading(true);
        setOffersError(false);
        try {
            const [pending, accepted, awaiting] = await Promise.all([
                fetchShiftOffersService({ status: 'PENDING' }),
                fetchShiftOffersService({ status: 'ACCEPTED' }),
                fetchShiftOffersService({ status: 'ACCEPTED_AWAITING_PAYMENT' }),
            ]);
            if (!review.owns() || request !== offersGeneration.current) return false;
            pending.forEach((offer) => rememberRoleEligibility(ineligibleOfferShiftIds.current, offer.shiftDetail));
            awaitingOfferScope.current = review.current;
            setAwaitingBookings(awaiting.filter((offer) => offer.shiftDetail?.visibility === 'PLATFORM'));
        setOffers((pending as ShiftOffer[]).filter(
                (offer) => String(offer.status ?? '').toUpperCase() === 'PENDING'
            ));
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
                })
            );
            return true;
        } catch (err) {
            if (!review.owns() || request !== offersGeneration.current) return false;
            console.error('Failed to load offers', err);
            setOffersError(true);
            return false;
        } finally {
            if (review.owns() && request === offersGeneration.current) setOffersLoading(false);
        }
    }, [review.current]);

    useEffect(() => {
        if (boardTab === 'accepted') {
            loadOffers();
        }
    }, [boardTab, loadOffers]);

    const offersByShift = useMemo(() => {
        const map = new Map<number, ShiftOffer[]>();
        offers.forEach((offer) => {
            if (String(offer.status ?? '').toUpperCase() !== 'PENDING') return;
            const shift = offer.shiftDetail;
            if (!shift) return;
            const list = map.get(shift.id) ?? [];
            list.push(offer);
            map.set(shift.id, list);
        });
        return map;
    }, [offers]);

    const offerShifts = useMemo(
        () =>
            Array.from(offersByShift.entries())
                .map(([, shiftOffers]) => {
                    const shift = shiftOffers[0]?.shiftDetail as Shift | undefined;
                    if (!shift) return null;

                    const offerSlotIds = new Set<number>();
                    const offerStatusBySlot: Record<number, string> = {};
                    const pendingOfferIdBySlot: Record<number, number> = {};
                    const shiftLevelOfferStatus = String(shiftOffers[0]?.status ?? '').toUpperCase();
                    shiftOffers.forEach((offer) => {
                        const raw = offer.slot ?? (offer as any).slotId ?? offer.slotDetail?.id ?? null;
                        const n = Number(raw);
                        if (!Number.isFinite(n)) return;
                        const slotId = n;
                        offerSlotIds.add(slotId);
                        const status = String(offer.status ?? '').toUpperCase();
                        offerStatusBySlot[slotId] = status;
                        if (status === 'PENDING') pendingOfferIdBySlot[slotId] = offer.id;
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
                        __pendingOfferIdBySlot: pendingOfferIdBySlot,
                        __shiftOfferStatus: shiftLevelOfferStatus,
                    } as Shift);
                })
                .filter(Boolean) as Shift[],
        [offersByShift]
    );

    const reloadTermsOffers = async (selected: ShiftOffer[]) => {
        if (!review.owns() || reviewOwner.current !== review.current || pendingOfferReview.current) return;
        const request = new AbortController();
        pendingOfferReview.current = request;
        const current = () => !request.signal.aborted && review.owns()
            && reviewOwner.current === review.current && pendingOfferReview.current === request;
        setTermsConfirming(true);
        setTermsState((prev) => transitionReloadStart(prev, selected));
        try {
            const freshPending = await fetchShiftOffersService({ status: 'PENDING', offerIds: selected.map(offer => offer.id), signal: request.signal });
            if (!current()) return;
            if (!selected.every(offer => freshPending.some(fresh => fresh.id === offer.id))) {
                setTermsState((prev) => transitionReloadFailure(prev, 'The selected offers are no longer available. Review the available offers again.'));
                return;
            }
            freshPending.forEach((offer) => rememberRoleEligibility(ineligibleOfferShiftIds.current, offer.shiftDetail));
            setOffers((prev) => prev.map((offer) => freshPending.find((fresh) => fresh.id === offer.id) ?? offer));
            setTermsState((prev) => {
                const next = transitionReloadSuccess(prev, freshPending);
                if (next.status === 'failed') {
                    showError('The selected offers are no longer available.');
                }
                return next;
            });
        } catch (fetchErr) {
            if (!current()) return;
            setTermsState((prev) =>
                transitionReloadFailure(prev, 'Shift engagement terms have changed. Failed to refresh terms. Please retry.')
            );
            showError('Failed to refresh updated terms. Please retry.');
        } finally {
            if (pendingOfferReview.current === request) {
                if (current()) setTermsConfirming(false);
                pendingOfferReview.current = null;
            }
        }
    };

    const acceptOffers = async (list: ShiftOffer[], payload?: ShiftOfferAcceptancePayload) => {
        if (!review.owns() || !list.length || acceptingTerms.current) return;
        if (payload && (pendingOfferReview.current || reviewOwner.current !== review.current || latestTerms.current !== termsState
            || !isTermsDialogVisible(termsState) || termsState.status !== 'fresh')) return;
        if (!payload) {
            if (pendingOfferReview.current && !pendingOfferReview.current.signal.aborted) return;
            const request = new AbortController();
            pendingOfferReview.current = request;
            reviewOwner.current = review.current;
            setTermsConfirming(true);
            try {
                const requestedIds = list.map(offer => offer.id);
                list = await fetchShiftOffersService({ status: 'PENDING', offerIds: requestedIds, signal: request.signal });
                if (request.signal.aborted || !review.owns() || reviewOwner.current !== review.current) return;
                if (list.length !== requestedIds.length || !requestedIds.every(id => list.some(offer => offer.id === id))) {
                    showError('The selected offers are no longer available.');
                    return;
                }
            } catch {
                if (!request.signal.aborted && review.owns()) showError('Could not refresh this offer. Please try again.');
                return;
            } finally {
                if (pendingOfferReview.current === request) {
                    pendingOfferReview.current = null;
                    if (!request.signal.aborted && review.owns()) setTermsConfirming(false);
                }
            }
            const selection = selectOffersForTerms(termsState, list);
            if (selection.needsReload) {
                setTermsState(selection.state);
                await reloadTermsOffers(list);
                return;
            }
            const blocked = list.some((offer) => Boolean(offer.engagementTermsPreview?.blocked));
            if (blocked) {
                showError('This offer cannot be confirmed until the required onboarding/payment details are completed.');
                return;
            }
            const requiresReview = list.some((offer) =>
                offer.engagementTermsPreview?.acceptanceRequired || offer.engagementTermsPreview?.scheduleOverlapWarning === true
                || offer.engagementTermsPreview?.cancellationPolicyConsentRequired === true
            );
            if (requiresReview) {
                setTermsState(selection.state);
                return;
            }
        }
        const { cancellationPolicyAccepted, ...legacyAcceptance } = payload ?? {};
        const needsPolicy = (offer: ShiftOffer) => offer.engagementTermsPreview?.cancellationPolicyConsentRequired === true;
        if (list.some(offer => needsPolicy(offer) && (cancellationPolicyAccepted !== true
            || !currentCancellationTerms(offer.engagementTermsPreview)))) return;
        acceptingTerms.current = true;
        setTermsConfirming(true);
        try {
            await Promise.all(list.map((offer) => acceptShiftOfferService(offer.id, {
                ...legacyAcceptance,
                termsVersion: offer.engagementTermsPreview?.termsVersion,
                ...(needsPolicy(offer) ? { cancellationPolicyAccepted: true } : {}),
            })));
            if (!review.owns()) return;
            reviewOwner.current = null;
            latestTerms.current = createTermsAcceptanceState();
            setTermsState(latestTerms.current);
            await loadOffers();
        } catch (err) {
            if (!review.owns()) return;
            if (isTermsChangedError(err)) {
                const termsMsg = 'Shift engagement terms have changed. Please review the updated terms and confirm again.';
                showError(termsMsg);
                setOffers((prev) => dropCachedOfferPreviews(prev, list.map((o) => o.id)));
                setTermsState((prev) => transitionTermsChanged(prev, list, termsMsg));
                await reloadTermsOffers(list);
                return;
            }
            showError(errorMessage(err, 'Failed to confirm the shift offer.'));
            throw err;
        } finally {
            acceptingTerms.current = false;
            if (review.owns()) setTermsConfirming(false);
        }
    };

    const handleConfirmOfferShift = async (targetShift: Shift) => {
        const list = (offersByShift.get(targetShift.id) ?? []).filter(
            (offer) => String(offer.status ?? '').toUpperCase() === 'PENDING'
        );
        await acceptOffers(list);
    };

    const handleConfirmOfferSlot = async (targetShift: Shift, slotId: number) => {
        const offer = (offersByShift.get(targetShift.id) ?? []).find((item) => {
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
        requireApplicationRole(applicationUnavailableReason(shift));
        if (!guardVerified()) {
            throw new Error('Not verified');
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
        const list = (offersByShift.get(targetShift.id) ?? []).filter(
            (offer) => String(offer.status ?? '').toUpperCase() === 'PENDING'
        );
        if (list.length == 0) return;
        await Promise.all(list.map((offer) => declineShiftOfferService(offer.id)));
        await loadOffers();
    };

    const openPrivatePaymentProfile = () => {
        setTermsState((prev) => dismissTermsAcceptance(prev));
        if (workerPaymentPath) {
            router.push(workerPaymentPath as any);
        }
    };

    const slotFilterMode =
        boardTab === 'interested' ? 'interested' : boardTab === 'rejected' ? 'rejected' : 'all';
    const boardTabForBoard = boardTab === 'saved' ? 'saved' : 'browse';
    const handleScroll = Animated.event(
        [{ nativeEvent: { contentOffset: { y: scrollY } } }],
        {
            useNativeDriver: false,
            listener: onScroll,
        }
    );

    if (!userId) return null;

    const payrollContent = payrollActivationOffers.length > 0 ? (
                                <View style={styles.payrollSection}>
                                    <Text variant="titleMedium" style={styles.payrollTitle}>
                                        Payroll setup for confirmed shifts
                                    </Text>
                                    <Text variant="bodySmall" style={styles.placeholderText}>
                                        These TFN shifts are confirmed and stay timesheet-only until your private TFN/super setup is complete. The pharmacy never receives your TFN or super member number.
                                    </Text>
                                    {payrollActivationOffers.map((offer) => {
                                        const preview = offer.engagementTermsPreview;
                                        const ready =
                                            preview?.payrollSetupStatus === 'READY'
                                            && !preview?.awardPayrollReviewRequired;
                                        const missing = preview?.payrollMissingFields || [];
                                        const shift = offer.shiftDetail as any;
                                        const pharmacyName =
                                            preview?.pharmacyName
                                            || shift?.pharmacyDetail?.name
                                            || shift?.pharmacyName
                                            || 'Confirmed shift';
                                        return (
                                            <View key={offer.id} style={styles.payrollCard}>
                                                <View style={styles.chipRow}>
                                                    <Pill label="TFN" tone="violet" />
                                                    <Pill
                                                        label={ready ? 'Ready for pharmacy activation' : 'Timesheet only · setup required'}
                                                        tone={ready ? 'green' : 'amber'}
                                                    />
                                                </View>
                                                <Text style={styles.payrollItemTitle}>
                                                    {pharmacyName}
                                                </Text>
                                                <Text style={styles.placeholderText}>
                                                    {preview?.awardClassification
                                                        ? `${preview.awardClassification.replaceAll('_', ' ')} · `
                                                        : ''}
                                                    {offer.settlementChannel === 'TIMESHEET_ONLY'
                                                        ? 'Currently timesheet only'
                                                        : offer.settlementChannel}
                                                </Text>
                                                {missing.length > 0 ? (
                                                    <Text style={styles.warningText}>
                                                        Private setup needed: {missing.map((field) => field.replaceAll('_', ' ')).join(', ')}
                                                    </Text>
                                                ) : null}
                                                {preview?.awardPayrollReviewRequired ? (
                                                    <Text style={styles.warningText}>
                                                        Award/overtime review is required before payroll activation.
                                                    </Text>
                                                ) : null}
                                                <View style={styles.payrollActions}>
                                                    {!ready && workerPaymentPath ? (
                                                        <KitButton
                                                            label="Complete private profile"
                                                            variant="outlined"
                                                            onPress={openPrivatePaymentProfile}
                                                        />
                                                    ) : null}
                                                    <Text style={styles.placeholderText}>Your pharmacy manager activates payroll after confirming the requirements.</Text>
                                                </View>
                                            </View>
                                        );
                                    })}
                                </View>
                            ) : null;

    const boardHeader = !hideTabs ? <BoardTabs value={boardTab} onChange={handleBoardTabChange} savedCount={savedShiftIds.size} /> : null;

    return (
        <View style={styles.container}>
            {boardTab === 'accepted' ? (
                offersLoading ? (
                    <ScrollView>{boardHeader}<ContentState kind="loading" style={styles.state} /></ScrollView>
                ) : offersError ? (
                    <ScrollView>{boardHeader}<ContentState
                        kind="error"
                        title="Your offers did not load"
                        description="Check your connection, then try again."
                        onAction={() => void loadOffers()}
                        style={styles.state}
                    /></ScrollView>
                ) : (
                        <>
                            {offerShifts.length === 0 ? (
                                <ScrollView>{boardHeader}
                                <ContentState
                                    kind="empty"
                                    title="No pending offers"
                                    description="When a pharmacy offers you a shift, you confirm it here."
                                    style={styles.state}
                                /><AwaitingBookingReview offers={awaitingOfferScope.current === review.current ? awaitingBookings : []} onChanged={loadOffers} scopeKey={scopeKey} />{payrollContent}</ScrollView>
                            ) : (
                                <ShiftsBoard
                                    header={boardHeader}
                                    footer={<><AwaitingBookingReview offers={awaitingOfferScope.current === review.current ? awaitingBookings : []} onChanged={loadOffers} scopeKey={scopeKey} />{payrollContent}</>}
                                    title="Offers"
                                    shifts={offerShifts}
                                    loading={offersLoading}
                                    onApplyAll={handleConfirmOfferShift}
                                    onApplySlot={handleConfirmOfferSlot}
                                    onSubmitCounterOffer={handleSubmitOfferTabCounterOffer}
                                    counterOfferGuard={guardVerified}
                                    applicationUnavailableReason={offerCounterUnavailableReason}
                                    onRejectShift={handleDeclineOfferShift}
                                    onRejectSlot={undefined}
                                    enableSaved={false}
                                    hideSaveToggle
                                    hideFiltersAndSort
                                    hideTabs
                                    disableLocalPersistence
                                    applyLabel="Confirm"                                    readOnlyActions
                                    disableActionGuards
                                    actionDisabledGuard={(shift) =>
                                        termsConfirming || !(offersByShift.get(shift.id) ?? []).some(
                                            (offer) => String(offer.status ?? '').toUpperCase() === 'PENDING'
                                        )
                                    }
                                    onRefresh={async () => { await loadOffers(); }}
                                    onScroll={onScroll}
                                    fallbackToAllShiftsWhenEmpty
                                    showAllSlots
                                />
                            )}


                        </>
                )
            ) : loadError ? (
                <ScrollView>{boardHeader}<ContentState
                    kind="error"
                    title="Public shifts did not load"
                    description="Check your connection, then try again."
                    onAction={() => void loadShifts(debouncedFilters, page)}
                    style={styles.state}
                /></ScrollView>
            ) : (
                <ShiftsBoard
                    header={boardHeader}
                    title="Public shifts"
                    emptyBoardSettings={settingsPersona ? {
                        availability: () => router.push(`/${settingsPersona}/availability`),
                        notifications: () => router.push('/alert-settings'),
                    } : undefined}
                    shifts={shifts}
                    loading={loading}
                    useServerFiltering
                    filters={filters}
                    onFiltersChange={handleFiltersChange}
                    totalCount={totalCount}
                    pageExclusions={pageExclusions}
                    page={page}
                    pageSize={pageSize}
                    onPageChange={setPage}
                    onApplyAll={handleApplyAll}
                    onApplySlot={handleApplySlot}
                    onApplySlots={handleApplySlots}
                    onSubmitCounterOffer={handleSubmitPublicCounterOffer}
                    counterOfferGuard={guardVerified}
                    applicationUnavailableReason={applicationUnavailableReason}
                    savedShiftIds={Array.from(savedShiftIds)}
                    onToggleSave={handleToggleSave}
                    initialAppliedShiftIds={appliedShiftIds}
                    initialAppliedSlotIds={appliedSlotIds}
                    hideTabs
                    activeTabOverride={boardTabForBoard}
                    onActiveTabChange={(tab) => handleBoardTabChange(tab as any)}
                    onRefresh={() => loadShifts(debouncedFilters, page)}
                    disableLocalPersistence
                    slotFilterMode={slotFilterMode}
                    onScroll={handleScroll}
                />
            )}
            <ShiftEngagementTermsDialog
                visible={reviewOwner.current === review.current && isTermsDialogVisible(termsState)}
                offers={termsState.offers}
                loading={termsConfirming || termsState.status === 'reloading'}
                status={termsState.status}
                error={termsState.error}
                onDismiss={() => {
                    if (!review.owns() || reviewOwner.current !== review.current || latestTerms.current !== termsState || acceptingTerms.current) return;
                    reviewOwner.current = null;
                    pendingOfferReview.current?.abort();
                    setTermsConfirming(false);
                    latestTerms.current = dismissTermsAcceptance(termsState);
                    setTermsState(latestTerms.current);
                }}
                onConfirm={(payload) => acceptOffers(termsState.offers, payload)}
                onRetry={() => {
                    if (latestTerms.current !== termsState || acceptingTerms.current) return;
                    void reloadTermsOffers(termsState.offers.length > 0 ? termsState.offers : termsState.selectedOfferIds.map((id) => ({ id } as ShiftOffer)));
                }}
                onOpenPaymentProfile={workerPaymentPath ? openPrivatePaymentProfile : undefined}
            />
            <Portal>
                <Snackbar
                    visible={errorOpen}
                    onDismiss={() => setErrorOpen(false)}
                    duration={4000}
                >
                    {error || 'Something went wrong. Please try again.'}
                </Snackbar>
            </Portal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
    },
    state: {
        width: undefined,
        margin: space.lg,
    },
    placeholderText: {
        color: colors.textSecondary,
        textAlign: 'center',
    },
    offerWorkspace: {
        flex: 1,
        gap: space.lg,
    },
    payrollSection: {
        gap: 10,
        paddingHorizontal: space.lg,
    },
    payrollTitle: {
        fontFamily: font.outfit.medium,
        fontSize: type.titleMedium.fontSize,
        lineHeight: type.titleMedium.lineHeight,
        color: colors.textPrimary,
    },
    payrollCard: {
        backgroundColor: colors.surfaceBg,
        borderRadius: radius.card,
        borderCurve: 'continuous',
        borderWidth: 1,
        borderColor: colors.border,
        padding: space.lg,
        gap: space.sm,
    },
    payrollCardContent: {
        gap: 8,
    },
    payrollItemTitle: {
        fontFamily: font.inter.semiBold,
        fontSize: type.labelLarge.fontSize,
        lineHeight: type.labelLarge.lineHeight,
        color: colors.textPrimary,
    },
    chipRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    payrollActions: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginTop: 4,
    },
    warningText: {
        color: colors.status.amber.fg,
    },
    successText: {
        marginHorizontal: space.lg,
        color: colors.status.green.fg,
        fontFamily: font.inter.semiBold,
    },
});
