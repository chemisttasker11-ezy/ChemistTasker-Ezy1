import { ShiftNoShowLink } from '@/features/cancellations/CancellationLink';
import React from 'react';
import { ManagerOfferRequirements } from '@/features/offers/OfferRequirements';
import { PostLifecycleControl } from '@/features/shifts/PostLifecycle';
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import {
  Button,
  Card,
  Checkbox,
  Divider,
  Text,
} from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import {
  Store,
  Share2,
  Pencil,
  MapPin,
  Calendar,
  Users,
  Heart,
  ChevronUp,
  CreditCard,
} from 'lucide-react-native';
import { Pill } from '@/components/ui/Pill';
import { colors as tokenColors, font, radius, space, touch, themed } from '@/constants/tokens';
import { ShiftTermsSummary } from '../ShiftTermsSummary';
import type { Dispatch, SetStateAction } from 'react';
import type {
  EscalationLevelKey,
  Shift,
  ShiftInterest,
  ShiftMemberStatus,
} from '@chemisttasker/shared-core';
import { bookingOptionPaymentCountdown, bookingOptionsOverlap, getShiftAudienceLevel, postedBookingSelection } from '@chemisttasker/shared-core';
import { ReducedDatesReview } from './ReducedDatesReview';
import { BookingAgreements } from '../BookingAgreements';
import { BookingNotes } from '@/features/booking-notes/BookingNotes';
import { OfferWithdrawals } from '../OfferWithdrawals';

import EscalationStepper from './components/Escalation/EscalationStepper';
import PublicLevelView from './components/Candidates/PublicLevelView';
import CommunityLevelView from './components/Candidates/CommunityLevelView';
import CandidatesSkeleton from './components/CandidatesSkeleton';
import {
  PUBLIC_LEVEL_KEY,
  deriveLevelSequence,
  getCurrentLevelKey,
  getLocationText,
  getShiftSummary,
} from './utils/shiftHelpers';
import { dedupeMembers } from './utils/candidateHelpers';
import { getCardBorderColor } from './utils/displayHelpers';
import {
  countUniquePeople,
  formatAuSlotDateTime,
  getCandidateUserId,
  getSlotIds,
  interestBelongsToSlot,
  isActiveCounterOffer,
  offerBelongsToSlot,
  resolveSlotIdAny,
  toFiniteNumber,
} from './utils/activeShiftRuntime';
import type { DeleteConfirmDialogState } from './types';
import { customTheme } from './theme';
import { styles } from './styles';

type Setter<T> = Dispatch<SetStateAction<T>>;

const humanize = (value: string) => value.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());

type DataProps = {
  orderedShifts: Shift[];
  paymentClock?: number;
  tabData: Record<string, any>;
  counterOffersByShift: Record<number, any[]>;
  counterOffersLoadingByShift: Record<number, boolean>;
  counterOffersErrorByShift?: Record<number, string | null>;
};

type StateProps = {
  expandedShifts: Set<number>;
  selectedLevelByShift: Record<number, EscalationLevelKey>;
  selectedSlotByShift: Record<number, number>;
  paymentSlotSelection: Record<number, number[]>;
  setPaymentSlotSelection: Setter<Record<number, number[]>>;
  pillPayingShiftId: number | null;
  sharingShiftId: number | null;
  actionLoading: Record<string, boolean>;
  slotHasUpdatesByShift: Record<number, Record<number, boolean>>;
  revealingInterestId: number | null;
  buzzLoadingOfferId: number | null;
  reviewLoadingId: number | null;
  setDeleteConfirmDialog: Setter<DeleteConfirmDialogState>;
  setSelectedLevelByShift: Setter<Record<number, EscalationLevelKey>>;
};

type ActionProps = {
  getTabKey: (shiftId: number, levelKey: EscalationLevelKey) => string;
  resolveSlotId: (slot: any) => number | null;
  isDedicatedShift: (shift: Shift) => boolean;
  handlePayWithStripe: (shift: Shift, offerIds?: number[]) => Promise<void>;
  handlePayWithPills: (shift: Shift, offerIds?: number[]) => Promise<void>;
  handleShare: (shift: Shift) => void | Promise<void>;
  handleEditShift: (shift: Shift) => void;
  toggleShiftExpansion: (shiftId: number) => void;
  handleLevelChange: (shift: Shift, level: EscalationLevelKey) => void;
  handleEscalate: (shiftId: number, level: EscalationLevelKey) => Promise<boolean>;
  loadTabDataForShift: (shift: Shift, level: EscalationLevelKey) => Promise<any>;
  loadCounterOffers: (shiftId: number) => Promise<void>;
  loadShifts: () => Promise<any>;
  onShiftLayout?: (shiftId: number, y: number) => void;
  handleRevealInterest: (shift: Shift, interest: ShiftInterest) => Promise<void>;
  handleSlotSelection: (shiftId: number, slotId: number) => void;
  handleReviewOffer: (shift: Shift, offer: any, tabDataState: any, slotId: number | null) => Promise<void>;
  handleBuzzWorker: (offerId: number) => Promise<void>;
  handleReviewCandidate: (
    shift: Shift,
    member: ShiftMemberStatus,
    offer: any | null,
    slotId: number | null,
  ) => Promise<void>;
};

type Props = {
  data: DataProps;
  state: StateProps;
  actions: ActionProps;
};

export default function ActiveShiftCards({ data, state, actions }: Props) {
  const {
    orderedShifts,
    tabData,
    counterOffersByShift,
    counterOffersLoadingByShift,
    counterOffersErrorByShift = {},
  } = data;
  const {
    expandedShifts,
    selectedLevelByShift,
    selectedSlotByShift,
    paymentSlotSelection,
    setPaymentSlotSelection,
    pillPayingShiftId,
    sharingShiftId,
    actionLoading,
    slotHasUpdatesByShift,
    revealingInterestId,
    buzzLoadingOfferId,
    reviewLoadingId,
    setSelectedLevelByShift,
  } = state;
  const {
    getTabKey,
    resolveSlotId,
    isDedicatedShift,
    handlePayWithStripe,
    handlePayWithPills,
    handleShare,
    handleEditShift,
    toggleShiftExpansion,
    handleLevelChange,
    handleEscalate,
    loadTabDataForShift,
    loadCounterOffers,
    loadShifts,
    onShiftLayout,
    handleRevealInterest,
    handleSlotSelection,
    handleReviewOffer,
    handleBuzzWorker,
    handleReviewCandidate,
  } = actions;

  return (
    <>
                {orderedShifts.map((shift, idx) => {
                    const isDedicated = isDedicatedShift(shift);
                    const prev = idx > 0 ? orderedShifts[idx - 1] : null;
                    const showSectionHeader = isDedicated && (idx === 0 || (prev && isDedicatedShift(prev) !== isDedicated));
                    const isExpanded = expandedShifts.has(shift.id);
                    const isSingleUserShift = Boolean((shift as any).singleUserOnly);
                    const shiftLevel = getCurrentLevelKey(shift);
                    const audience = getShiftAudienceLevel(shiftLevel);
                    const selectedLevel = selectedLevelByShift[shift.id] ?? shiftLevel;
                    const tabKey = getTabKey(shift.id, selectedLevel);
                    const currentTabData = tabData[tabKey] || { loading: false };
                    const viewableLevelKeys = deriveLevelSequence(
                        shiftLevel,
                        (shift as any).allowedEscalationLevels,
                    );
                    const communityLevelKeys = viewableLevelKeys.filter(level => level !== PUBLIC_LEVEL_KEY);
                    const communityTabData = communityLevelKeys.map(level => tabData[getTabKey(shift.id, level)]);
                    const communityDataError = communityTabData.find((data) => data?.error)?.error as string | undefined;
                    const communityDataLoading = communityLevelKeys.some((level, index) => {
                        const data = communityTabData[index];
                        return !data || data.loading;
                    });
                    const selectedSlotId = isSingleUserShift
                        ? null
                        : selectedSlotByShift[shift.id] ?? resolveSlotId(shift.slots?.[0]) ?? null;
                    const offers = counterOffersByShift[shift.id];
                    const counterOffersLoaded = Object.prototype.hasOwnProperty.call(counterOffersByShift, shift.id);
                    const counterOffersLoading = counterOffersLoadingByShift[shift.id] ?? false;
                    const counterOffersError = counterOffersErrorByShift[shift.id];
                    const slotIds = getSlotIds(shift);
                    const consolidatedMembersBySlot = slotIds.reduce<Record<number, ShiftMemberStatus[]>>((acc, slotId) => {
                        acc[slotId] = dedupeMembers(communityLevelKeys.flatMap((level, index) => (
                            communityTabData[index]?.membersBySlot?.[slotId] || []
                        ).map((member: any) => ({ ...member, sourceVisibility: level }))));
                        return acc;
                    }, {});
                    const consolidatedMembers = dedupeMembers(communityLevelKeys.flatMap((level, index) => (
                        communityTabData[index]?.members || []
                    ).map((member: any) => ({ ...member, sourceVisibility: level }))));
                    const knownCommunityUserIds = new Set(
                        consolidatedMembers
                            .map(getCandidateUserId)
                            .filter((id): id is number => id != null)
                    );
                    const publicInterests = (currentTabData.interestsAll || []).filter((interest: any) => {
                        const userId = getCandidateUserId(interest);
                        return userId == null || !knownCommunityUserIds.has(userId);
                    });
                    const publicOffers = (offers || []).filter((offer: any) => {
                        const userId = getCandidateUserId(offer);
                        return userId == null || !knownCommunityUserIds.has(userId);
                    });
                    const membersForView = isSingleUserShift
                        ? consolidatedMembers
                        : consolidatedMembersBySlot[selectedSlotId ?? -1] || [];

                    const cardBorderColor = getCardBorderColor((shift as any).visibility ?? 'PLATFORM');
                    const summaryText = getShiftSummary(shift);
                    const location = getLocationText(shift);
                    const roleNeeded = (shift as any).roleNeeded ?? (shift as any).role_needed ?? null;
                    const employmentType = (shift as any).employmentType ?? (shift as any).employment_type ?? null;
                    const isUrgent = Boolean(shift.uiIsUrgent ?? (shift as any).isUrgent ?? (shift as any).is_urgent);
                    const description = (shift as any).description ?? null;
                    const hasBadges = Boolean(roleNeeded || employmentType || isUrgent);
                    const labelOverrides = undefined;
                    const slotsCount = Array.isArray((shift as any).slots) ? (shift as any).slots.length : 0;
                    const allMembers = isSingleUserShift
                        ? consolidatedMembers
                        : Object.values(consolidatedMembersBySlot || {}).flatMap((slotMembers: any) => (
                            Array.isArray(slotMembers) ? slotMembers : []
                        ));
                    const allInterests = publicInterests;
                    const allOffers = publicOffers;
                    const slotById = new Map<number, any>();
                    (((shift as any).slots || []) as any[]).forEach((slot) => {
                        const slotId = resolveSlotIdAny(slot);
                        if (slotId != null) slotById.set(slotId, slot);
                    });
                    const bookingOptions = new Map((shift.paymentOptions ?? []).map((option) => [option.offerId, option]));
                    const directPaymentOptions = (((shift as any).paymentOptions ?? (shift as any).payment_options ?? []) as any[])
                        .map((option) => {
                            const offerId = toFiniteNumber(option.offerId ?? option.offer_id);
                            const slotId = toFiniteNumber(option.slotId ?? option.slot_id);
                            if (!offerId) return null;
                            const slot = (slotId == null ? undefined : slotById.get(slotId)) || {
                                id: slotId,
                                date: option.slotDate ?? option.slot_date,
                                start_time: option.startTime ?? option.start_time,
                                end_time: option.endTime ?? option.end_time,
                            };
                            return {
                                offerId,
                                slotId: slotId ?? 0,
                                slot,
                                name: option.candidateName ?? option.candidate_name ?? option.candidateEmail ?? option.candidate_email ?? 'Participant',
                            };
                        })
                        .filter(Boolean) as Array<{ offerId: number; slotId: number; slot: any; name: string }>;
                    const memberPaymentOptions = dedupeMembers(allMembers)
                        .map((member: any) => {
                            const offerId = toFiniteNumber(member.awaitingPaymentOfferId ?? member.awaiting_payment_offer_id);
                            const slotId = toFiniteNumber(member.slotId ?? member.slot_id) ?? selectedSlotId;
                            if (!offerId || (!slotId && !isSingleUserShift)) return null;
                            const resolvedSlotId = slotId ?? 0;
                            return {
                                offerId,
                                slotId: resolvedSlotId,
                                slot: slotById.get(resolvedSlotId) || ((shift as any).slots || [])[0] || null,
                                name: member.displayName || member.display_name || member.name || member.email || 'Participant',
                            };
                        })
                        .filter(Boolean) as Array<{ offerId: number; slotId: number; slot: any; name: string }>;
                    const publicInterestPaymentOptions = dedupeMembers(allInterests)
                        .map((interest: any) => {
                            const offerId = toFiniteNumber(interest.awaitingPaymentOfferId ?? interest.awaiting_payment_offer_id);
                            const slotId = toFiniteNumber(interest.slotId ?? interest.slot_id) ?? selectedSlotId;
                            if (!offerId || (!slotId && !isSingleUserShift)) return null;
                            const resolvedSlotId = slotId ?? 0;
                            return {
                                offerId,
                                slotId: resolvedSlotId,
                                slot: slotById.get(resolvedSlotId) || ((shift as any).slots || [])[0] || null,
                                name: interest.displayName || interest.display_name || interest.userName || interest.user_name || interest.email || 'Participant',
                            };
                        })
                        .filter(Boolean) as Array<{ offerId: number; slotId: number; slot: any; name: string }>;
                    const paymentRequiredOffers = directPaymentOptions.length > 0
                        ? directPaymentOptions
                        : [...memberPaymentOptions, ...publicInterestPaymentOptions].filter((item, index, list) => (
                            list.findIndex((candidate) => candidate.offerId === item.offerId) === index
                        ));
                    const payableOfferIds = paymentRequiredOffers.map((item) => item.offerId);
                    const optionsOverlap = (first: typeof paymentRequiredOffers[number], second: typeof paymentRequiredOffers[number]) => {
                        const left = bookingOptions.get(first.offerId);
                        const right = bookingOptions.get(second.offerId);
                        return left && right ? bookingOptionsOverlap(left, right) : first.slotId === second.slotId;
                    };
                    const needsChoice = paymentRequiredOffers.some((item, index) =>
                        paymentRequiredOffers.slice(index + 1).some((next) =>
                            optionsOverlap(item, next)
                            || bookingOptions.get(item.offerId)?.confirmationMethod !== bookingOptions.get(next.offerId)?.confirmationMethod
                        ),
                    );
                    const defaultPaymentOfferIds = needsChoice ? [] : payableOfferIds;
                    const rawSelectedPaymentOfferIds = paymentSlotSelection[shift.id];
                    const selectedPaymentOfferIds = (rawSelectedPaymentOfferIds ?? defaultPaymentOfferIds).filter((offerId) => payableOfferIds.includes(offerId));
                    const effectivePaymentOfferIds = selectedPaymentOfferIds;
                    const paymentUnitCount = effectivePaymentOfferIds.length;
                    const bookingSelection = postedBookingSelection(shift, effectivePaymentOfferIds);
                    const includesPendingReduction = effectivePaymentOfferIds.some((id) => Boolean(bookingOptions.get(id)?.reducedDateProposal));
                    const showPaymentRequired = paymentRequiredOffers.length > 0;
                    const updatedSlotCount = Object.values(slotHasUpdatesByShift[shift.id] ?? {}).filter(Boolean).length;
                    const candidatesCount = countUniquePeople([
                        ...dedupeMembers(allMembers),
                        ...allInterests,
                        ...allOffers,
                    ]);
                    const interestsCount = countUniquePeople([
                        ...dedupeMembers(allMembers.filter((member: any) => member?.status === 'interested')),
                        ...allInterests,
                        ...allOffers.filter(isActiveCounterOffer),
                    ]);
                    const slotCandidateCounts = slotIds.reduce<Record<number, number>>((acc, slotId) => {
                        const slotMembers = consolidatedMembersBySlot[slotId] || [];
                        const slotInterests = allInterests.filter((interest: any) => interestBelongsToSlot(interest, slotId));
                        const slotOffers = allOffers.filter((offer: any) => offerBelongsToSlot(offer, slotId));
                        acc[slotId] = countUniquePeople([
                            ...dedupeMembers(slotMembers),
                            ...slotInterests,
                            ...slotOffers,
                        ]);
                        return acc;
                    }, {});
                    const slotStatusCounts = slotIds.reduce<Record<number, { interested: number; assigned: number; rejected: number; noResponse: number }>>((acc, slotId) => {
                        const slotMembers = dedupeMembers(consolidatedMembersBySlot[slotId] || []);
                        const slotInterests = allInterests.filter((interest: any) => interestBelongsToSlot(interest, slotId));
                        const slotOffers = allOffers.filter((offer: any) => offerBelongsToSlot(offer, slotId));
                        const slotNoResponse = countUniquePeople(slotMembers.filter((member: any) => member?.status === 'no_response'));
                        const shiftNoResponse = countUniquePeople(dedupeMembers(consolidatedMembers).filter((member: any) => member?.status === 'no_response'));
                        acc[slotId] = {
                            interested: countUniquePeople([
                                ...slotMembers.filter((member: any) => member?.status === 'interested'),
                                ...slotInterests,
                                ...slotOffers.filter(isActiveCounterOffer),
                            ]),
                            assigned: countUniquePeople(slotMembers.filter((member: any) => member?.status === 'accepted')),
                            rejected: countUniquePeople(slotMembers.filter((member: any) => member?.status === 'rejected')),
                            noResponse: slotNoResponse || shiftNoResponse,
                        };
                        return acc;
                    }, {});
                    if (selectedSlotId != null) {
                        const selectedMembers = dedupeMembers(membersForView);
                        slotStatusCounts[selectedSlotId] = {
                            interested: countUniquePeople([
                                ...selectedMembers.filter((member: any) => member?.status === 'interested'),
                                ...allInterests.filter((interest: any) => interestBelongsToSlot(interest, selectedSlotId)),
                                ...allOffers.filter((offer: any) => offerBelongsToSlot(offer, selectedSlotId) && isActiveCounterOffer(offer)),
                            ]),
                            assigned: countUniquePeople(selectedMembers.filter((member: any) => member?.status === 'accepted')),
                            rejected: countUniquePeople(selectedMembers.filter((member: any) => member?.status === 'rejected')),
                            noResponse: countUniquePeople(selectedMembers.filter((member: any) => member?.status === 'no_response')),
                        };
                    }

                    return (
                        <React.Fragment key={shift.id}>
                            {showSectionHeader && (
                                <Text style={styles.sectionTitle}>
                                    {isDedicated ? 'Direct / Private Offers' : 'Active Shifts'}
                                </Text>
                            )}
                            <Card
                                style={styles.shiftCard}
                                onLayout={(event) => onShiftLayout?.(shift.id, event.nativeEvent.layout.y)}
                            >
                            <View style={[styles.cardAccent, { backgroundColor: cardBorderColor }]} />

                            <Card.Content>
                                <TouchableOpacity
                                    style={styles.cardPressArea}
                                    activeOpacity={0.85}
                                    onPress={() => toggleShiftExpansion(shift.id)}
                                >
                                <View style={styles.cardTopRow}>
                                    <View
                                        style={[styles.pharmacyMark, { backgroundColor: cardBorderColor }]}
                                    >
                                        <Store size={22} color="#fff" />
                                    </View>
                                    <View style={styles.cardTitleBlock}>
                                        <Text style={styles.cardTitle} numberOfLines={2}>
                                            {(shift as any).pharmacyDetail?.name ?? 'Unnamed Pharmacy'}
                                        </Text>
                                        {summaryText ? (
                                            <Text style={styles.cardSubtitle} numberOfLines={2}>
                                                {summaryText}
                                            </Text>
                                        ) : null}
                                    </View>
                                    <View style={styles.headerActions}>
                                        <TouchableOpacity
                                            onPress={(event) => {
                                                event.stopPropagation();
                                                handleShare(shift);
                                            }}
                                            disabled={sharingShiftId === shift.id}
                                            style={localStyles.iconTouchTarget}
                                            accessibilityRole="button"
                                            accessibilityLabel="Share shift link"
                                        >
                                            <Share2 size={18} color={tokenColors.textMuted} />
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            onPress={(event) => {
                                                event.stopPropagation();
                                                handleEditShift(shift);
                                            }}
                                            style={localStyles.iconTouchTarget}
                                            accessibilityRole="button"
                                            accessibilityLabel="Edit shift"
                                        >
                                            <Pencil size={18} color={tokenColors.textMuted} />
                                        </TouchableOpacity>
                                        <PostLifecycleControl shiftId={shift.id} postingState={shift.postingState}
                                            onChanged={async () => { await loadTabDataForShift(shift, selectedLevel); await loadShifts(); }} />
                                    </View>
                                </View>

                                {hasBadges || shift.postingState?.state === 'WITHDRAWN' ? (
                                    <View style={styles.badgeRow}>
                                        {shift.postingState?.state === 'WITHDRAWN' ? <Pill label="Post withdrawn" tone="amber" /> : null}
                                        {roleNeeded && (
                                            <Pill label={humanize(String(roleNeeded))} tone="violet" />
                                        )}
                                        {employmentType && (
                                            <Pill label={humanize(String(employmentType))} tone="neutral" />
                                        )}
                                        {isUrgent && (
                                            <Pill label="Urgent" tone="red" />
                                        )}
                                    </View>
                                ) : null}

                                <View style={styles.metaRow}>
                                    <MapPin size={14} color={tokenColors.textMuted} style={{ marginRight: 4 }} />
                                    <Text style={styles.location} numberOfLines={1}>
                                        {location}
                                    </Text>
                                </View>

                                <View style={{ marginTop: space.sm }}>
                                    <ShiftTermsSummary shift={shift} />
                                </View>

                                <View style={styles.statsRow}>
                                    <View style={styles.statBox}
                                        accessible accessibilityLabel={`${slotsCount || '-'} slots`}
                                        accessibilityHint="Dates in this shift. Each date is filled separately.">
                                        <Calendar size={16} color={tokenColors.primary} style={styles.statIcon} />
                                        <View>
                                            <Text style={styles.statValue}>{slotsCount || '-'}</Text>
                                            <Text style={styles.statLabel}>Slots</Text>
                                        </View>
                                    </View>
                                    <View style={styles.statDivider} />
                                    <View style={styles.statBox}
                                        accessible accessibilityLabel={`${candidatesCount} candidates`}
                                        accessibilityHint="Everyone who responded or was invited, across all dates and audiences.">
                                        <Users size={16} color={tokenColors.primary} style={styles.statIcon} />
                                        <View>
                                            <Text style={styles.statValue}>{candidatesCount}</Text>
                                            <Text style={styles.statLabel}>Candidates</Text>
                                        </View>
                                    </View>
                                    <View style={styles.statDivider} />
                                    <View style={styles.statBox}
                                        accessible accessibilityLabel={`${interestsCount} interested`}
                                        accessibilityHint="Said yes or sent an offer, and are waiting for your review.">
                                        <Heart size={16} color={tokenColors.primary} style={styles.statIcon} />
                                        <View>
                                            <Text style={styles.statValue}>{interestsCount}</Text>
                                            <Text style={styles.statLabel}>Interested</Text>
                                        </View>
                                    </View>
                                </View>
                                </TouchableOpacity>

                                <View style={localStyles.statusBar}>
                                    <View style={localStyles.statusPills}>
                                        {audience ? (
                                            <View accessible accessibilityRole="text"
                                                accessibilityHint={`Visible now to ${audience.reach}.${audience.scope === 'internal' ? ' Escalate inside the card to reach more people.' : ''}`}>
                                                <Pill tone={audience.scope === 'platform' ? 'cyan' : 'violet'}
                                                    label={`${audience.scope === 'platform' ? 'Platform' : 'Internal'} · ${audience.label}`} />
                                            </View>
                                        ) : null}
                                        {interestsCount > 0 ? (
                                            <Pill label={`${interestsCount} waiting for review`} tone="cyan" />
                                        ) : null}
                                        {showPaymentRequired ? <Pill label="Awaiting confirmation" tone="red" /> : null}
                                        {updatedSlotCount > 0 ? <Pill label="New activity" tone="amber" /> : null}
                                    </View>
                                    <Button
                                        mode="text"
                                        accessibilityRole="button"
                                        accessibilityState={{ expanded: isExpanded }}
                                        onPress={() => toggleShiftExpansion(shift.id)}
                                        style={localStyles.manageCandidates}
                                        contentStyle={localStyles.manageCandidatesContent}
                                    >
                                        {isExpanded ? 'Hide candidates' : 'Manage candidates'}
                                    </Button>
                                </View>

                                {isDedicated ? (
                                    <View style={styles.directBadgeRow}>
                                        <Pill label="Direct / Private" tone="violet" />
                                        <Pill label="Pending" tone="amber" />
                                    </View>
                                ) : null}

                                {isExpanded && (
                                    <>
                                        <Divider style={styles.divider} />
                                        <OfferWithdrawals shiftId={shift.id} onChanged={async () => { await loadTabDataForShift(shift, selectedLevel); await loadShifts(); }} />
                                        <ManagerOfferRequirements shiftId={shift.id} onChanged={async () => { await loadTabDataForShift(shift, selectedLevel); await loadShifts(); }} />
                                        {Boolean(shift.slotAssignments?.length || shift.bookingChanges?.length) ? (
                                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                                                <ShiftNoShowLink shift={shift} />
                                                <BookingAgreements shiftId={shift.id} />
                                                <BookingNotes shiftId={shift.id} />
                                            </View>
                                        ) : null}

                                        {description ? (
                                            <View style={styles.descriptionBox}>
                                                <Text style={styles.descriptionText}>{description}</Text>
                                            </View>
                                        ) : null}

                                            <EscalationStepper
                                                shift={shift}
                                                currentLevel={shiftLevel}
                                                selectedLevel={selectedLevel}
                                                onSelectLevel={(levelKey) => handleLevelChange(shift, levelKey)}
                                            onEscalate={async (_s, levelKey) => {
                                                const success = await handleEscalate(shift.id, levelKey);
                                                if (!success) return;
                                                const updatedShift = { ...shift, visibility: levelKey, visibilityLevel: levelKey } as Shift;
                                                setSelectedLevelByShift(prev => ({ ...prev, [shift.id]: levelKey }));
                                                await loadTabDataForShift(updatedShift, levelKey);
                                                await loadShifts();
                                                }}
                                                escalating={actionLoading[`escalate_${shift.id}`]}
                                            labelOverrides={labelOverrides}
                                            showPrivateFirst={isDedicated}
                                            />

                                        <Divider style={styles.divider} />

                                        {showPaymentRequired && (
                                            <View style={localStyles.paymentBox}>
                                                <View style={localStyles.paymentHeader}>
                                                    <CreditCard size={18} color={tokenColors.dangerText} />
                                                    <Text style={localStyles.paymentTitle}>Confirm booking</Text>
                                                    <Pill label={`${paymentUnitCount} selected`} tone="red" />
                                                </View>
                                                <Text style={localStyles.paymentSubtitle}>
                                                    {isSingleUserShift
                                                        ? `${paymentRequiredOffers.length} accepted offer${paymentRequiredOffers.length === 1 ? '' : 's'}`
                                                        : `${paymentUnitCount} selected of ${paymentRequiredOffers.length} accepted offer${paymentRequiredOffers.length === 1 ? '' : 's'}`}
                                                </Text>
                                                <View style={styles.paymentSlotList}>
                                                    {paymentRequiredOffers.map((item) => {
                                                        const checked = selectedPaymentOfferIds.includes(item.offerId);
                                                        const booking = bookingOptions.get(item.offerId);
                                                        const countdown = data.paymentClock == null ? null : bookingOptionPaymentCountdown(booking, data.paymentClock);
                                                        const bundleSlots = booking?.occurrences ?? [];
                                                        return (
                                                            <View key={`${shift.id}-${item.offerId}`}>
                                                            <TouchableOpacity
                                                                style={[styles.paymentSlotRow, localStyles.paymentRowMinHeight]}
                                                                accessibilityRole="checkbox"
                                                                accessibilityState={{ checked }}
                                                                onPress={() => {
                                                                    setPaymentSlotSelection((prev) => {
                                                                        const current = new Set(prev[shift.id] ?? defaultPaymentOfferIds);
                                                                        if (current.has(item.offerId)) {
                                                                            current.delete(item.offerId);
                                                                        } else {
                                                                            paymentRequiredOffers
                                                                                .filter((candidate) => optionsOverlap(candidate, item))
                                                                                .forEach((candidate) => current.delete(candidate.offerId));
                                                                            current.add(item.offerId);
                                                                        }
                                                                        return { ...prev, [shift.id]: Array.from(current) };
                                                                    });
                                                                }}
                                                            >
                                                                {<View pointerEvents="none" accessible={false}><Checkbox status={checked ? 'checked' : 'unchecked'} /></View>}
                                                                <View style={styles.paymentSlotText}>
                                                                    {bundleSlots.length > 0
                                                                        ? (
                                                                            <>
                                                                                <Text style={styles.paymentSlotTitle}>{item.name} | Offer #{item.offerId}</Text>
                                                                                {(bundleSlots.length > 0 ? bundleSlots : [item.slot]).filter(Boolean).map((slot: any, idx: number) => (
                                                                                    <Text key={bundleSlots[idx]?.occurrenceId ?? idx} style={styles.paymentSlotMeta}>
                                                                                        {formatAuSlotDateTime(slot)}
                                                                                    </Text>
                                                                                ))}
                                                                            </>
                                                                        )
                                                                        : (
                                                                            <>
                                                                                <Text style={styles.paymentSlotTitle}>{formatAuSlotDateTime(item.slot)}</Text>
                                                                                <Text style={styles.paymentSlotMeta}>
                                                                                    {item.name} | Offer #{item.offerId}
                                                                                </Text>
                                                                            </>
                                                                        )}
                                                                    {countdown ? <Text style={styles.paymentSlotMeta}>{countdown}</Text> : null}
                                                                </View>
                                                            </TouchableOpacity>
                                                            {booking && bundleSlots.length > 1 && (
                                                                <ReducedDatesReview key={bundleSlots.map((row) => row.occurrenceId).join(',')}
                                                                    option={booking} onSaved={loadShifts} />
                                                            )}
                                                            </View>
                                                        );
                                                    })}
                                                </View>
                                                <BookingAgreements shiftId={shift.id} />
                                                {includesPendingReduction && <Text accessibilityLiveRegion="polite">These actions book all accepted dates shown for the selected offers. The worker must agree to the proposed dates before you can book fewer dates.</Text>}
                                                <View style={styles.paymentButtonRow}>
                                                    <TouchableOpacity
                                                        style={[localStyles.payButton, localStyles.stripeButton, (paymentUnitCount === 0 || bookingSelection.mixed) && localStyles.buttonDisabled]}
                                                        disabled={paymentUnitCount === 0 || bookingSelection.mixed}
                                                        onPress={() => handlePayWithStripe(shift, effectivePaymentOfferIds)}
                                                        accessibilityRole="button"
                                                    >
                                                        <Text style={localStyles.stripeButtonText}>
                                                            {bookingSelection.confirmationMethod
                                                                ? (includesPendingReduction ? 'Book original dates' : 'Confirm accepted dates')
                                                                : (includesPendingReduction ? 'Book original dates by card' : 'Pay by card')}
                                                        </Text>
                                                    </TouchableOpacity>
                                                    {!bookingSelection.confirmationMethod && (
                                                    <TouchableOpacity
                                                        style={[localStyles.payButton, localStyles.pillsButton, (paymentUnitCount === 0 || bookingSelection.mixed || pillPayingShiftId === shift.id) && localStyles.buttonDisabled]}
                                                        disabled={paymentUnitCount === 0 || bookingSelection.mixed || pillPayingShiftId === shift.id}
                                                        onPress={() => handlePayWithPills(shift, effectivePaymentOfferIds)}
                                                        accessibilityRole="button"
                                                    >
                                                        {pillPayingShiftId === shift.id ? (
                                                            <ActivityIndicator size="small" color={tokenColors.onPrimary} />
                                                        ) : (
                                                            <Text style={localStyles.pillsButtonText}>
                                                                {includesPendingReduction ? 'Book original dates with Pills'
                                                                    : isSingleUserShift ? 'Pay with Pills' : 'Pay selected with Pills'}
                                                            </Text>
                                                        )}
                                                    </TouchableOpacity>
                                                    )}
                                                </View>
                                            </View>
                                        )}

                                        {currentTabData.loading ? (
                                            <CandidatesSkeleton />
                                        ) : currentTabData.error ? (
                                            <View style={{ padding: space.md }}>
                                                <Text>{String(currentTabData.error)}</Text>
                                                <Button onPress={() => void loadTabDataForShift(shift, selectedLevel)}>Retry candidates</Button>
                                            </View>
                                        ) : selectedLevel === PUBLIC_LEVEL_KEY ? (
                                            <>
                                                {counterOffersError ? (
                                                    <View style={{ padding: space.md }}>
                                                        <Text>{counterOffersError}</Text>
                                                        <Button onPress={() => void loadCounterOffers(shift.id)}>Retry counter offers</Button>
                                                    </View>
                                                ) : counterOffersLoading || !counterOffersLoaded ? (
                                                    <CandidatesSkeleton />
                                                ) : (
                                                    <PublicLevelView
                                                        shift={shift}
                                                        slotId={selectedSlotId}
                                                        slotHasUpdates={slotHasUpdatesByShift[shift.id] || {}}
                                                        slotCandidateCounts={slotCandidateCounts}
                                                        slotStatusCounts={slotStatusCounts}
                                                        interestsAll={publicInterests}
                                                        counterOffers={publicOffers}
                                                        counterOffersLoaded={counterOffersLoaded}
                                                        onReveal={handleRevealInterest}
                                                        onSelectSlot={(slotId) => handleSlotSelection(shift.id, slotId)}
                                                        onReviewOffer={(s, o, slotId) =>
                                                            handleReviewOffer(s, o, currentTabData, slotId)
                                                        }
                                                        revealingInterestId={revealingInterestId}
                                                        onBuzzWorker={handleBuzzWorker}
                                                        buzzLoadingOfferId={buzzLoadingOfferId}
                                                    />
                                                )}
                                                {communityDataError ? (
                                                    <View style={{ padding: space.md }}>
                                                        <Text>{String(communityDataError)}</Text>
                                                        <Button onPress={() => communityLevelKeys.forEach((level) => {
                                                            if (tabData[getTabKey(shift.id, level)]?.error) void loadTabDataForShift(shift, level);
                                                        })}>Retry member lists</Button>
                                                    </View>
                                                ) : communityDataLoading ? (
                                                    <CandidatesSkeleton />
                                                ) : (
                                                    <CommunityLevelView
                                                        shift={shift}
                                                        members={membersForView}
                                                        selectedSlotId={selectedSlotId}
                                                        slotHasUpdates={slotHasUpdatesByShift[shift.id] || {}}
                                                        slotCandidateCounts={slotCandidateCounts}
                                                        slotStatusCounts={slotStatusCounts}
                                                        offers={offers || []}
                                                        showSlotSelector={false}
                                                        onSelectSlot={(slotId) => handleSlotSelection(shift.id, slotId)}
                                                        onReviewCandidate={(member, _shiftId, offer, slotId) =>
                                                            handleReviewCandidate(shift, member, offer, slotId)
                                                        }
                                                        reviewLoadingId={reviewLoadingId}
                                                        onBuzzWorker={handleBuzzWorker}
                                                        buzzLoadingOfferId={buzzLoadingOfferId}
                                                    />
                                                )}
                                            </>
                                        ) : (
                                            communityDataError ? (
                                                <View style={{ padding: space.md }}>
                                                    <Text>{String(communityDataError)}</Text>
                                                    <Button onPress={() => communityLevelKeys.forEach((level) => {
                                                        if (tabData[getTabKey(shift.id, level)]?.error) void loadTabDataForShift(shift, level);
                                                    })}>Retry member lists</Button>
                                                </View>
                                            ) : communityDataLoading ? (
                                                <CandidatesSkeleton />
                                            ) : (
                                                <CommunityLevelView
                                                    shift={shift}
                                                    members={membersForView}
                                                    selectedSlotId={selectedSlotId}
                                                        slotHasUpdates={slotHasUpdatesByShift[shift.id] || {}}
                                                        slotCandidateCounts={slotCandidateCounts}
                                                        slotStatusCounts={slotStatusCounts}
                                                    offers={offers || []}
                                                    onSelectSlot={(slotId) => handleSlotSelection(shift.id, slotId)}
                                                    onReviewCandidate={(member, _shiftId, offer, slotId) =>
                                                        handleReviewCandidate(shift, member, offer, slotId)
                                                    }
                                                    reviewLoadingId={reviewLoadingId}
                                                    onBuzzWorker={handleBuzzWorker}
                                                    buzzLoadingOfferId={buzzLoadingOfferId}
                                                />
                                            )
                                        )}
                                        <TouchableOpacity
                                            style={localStyles.collapseButton}
                                            onPress={() => toggleShiftExpansion(shift.id)}
                                            accessibilityRole="button"
                                            accessibilityLabel="Collapse shift card"
                                        >
                                            <ChevronUp size={20} color={tokenColors.textMuted} />
                                            <Text style={localStyles.collapseText}>Collapse details</Text>
                                        </TouchableOpacity>
                                    </>
                                )}
                            </Card.Content>
                        </Card>
                        </React.Fragment>
                    );
                })}
    </>
  );
}

const localStyles = StyleSheet.create({
  statusBar: { borderTopWidth: 1, borderColor: tokenColors.border, paddingVertical: space.sm, paddingHorizontal: space.md, gap: space.sm },
  statusPills: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.xs },
  manageCandidates: { minHeight: touch.min, alignSelf: 'flex-end', justifyContent: 'center' },
  // Paper sizes the pressable from contentStyle, not style.
  manageCandidatesContent: { minHeight: touch.min },
  iconTouchTarget: {
    minHeight: touch.min,
    minWidth: touch.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paymentBox: {
    backgroundColor: tokenColors.dangerSoftBg,
    borderColor: themed('#FECACA', tokenColors.border),
    borderWidth: 1,
    borderRadius: radius.card,
    padding: space.md,
    marginVertical: space.sm,
  },
  paymentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    marginBottom: space.xs,
  },
  paymentTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: themed('#991B1B', tokenColors.status.red.fg),
    flex: 1,
  },
  paymentSubtitle: {
    fontSize: 12,
    color: themed('#7F1D1D', tokenColors.status.red.fg),
    marginBottom: space.sm,
  },
  paymentRowMinHeight: {
    minHeight: touch.min,
    alignItems: 'center',
  },
  payButton: {
    minHeight: touch.min,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    paddingHorizontal: space.sm,
  },
  stripeButton: {
    backgroundColor: '#DC2626',
  },
  stripeButtonText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 14,
  },
  pillsButton: {
    backgroundColor: tokenColors.primary,
  },
  pillsButtonText: {
    color: tokenColors.onPrimary,
    fontWeight: '600',
    fontSize: 14,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  collapseButton: {
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    paddingVertical: space.sm,
    marginTop: space.xs,
  },
  collapseText: {
    fontSize: 12,
    color: tokenColors.textMuted,
    fontWeight: '500',
  },
});
