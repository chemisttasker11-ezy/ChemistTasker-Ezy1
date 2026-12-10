// CommunityLevelView Component
// Displays community shift members grouped by status

import React from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { Divider, Surface, Text } from 'react-native-paper';
import { Store } from 'lucide-react-native';
import { Shift, ShiftMemberStatus, getShiftAudienceLevel } from '@chemisttasker/shared-core';
import { radius, space, colors, themed } from '@/constants/tokens';
import StatusCard from './StatusCard';
import SlotSelector from './SlotSelector';
import { dedupeMembers, findOfferForMemberInShift } from '../../utils/candidateHelpers';

interface CommunityLevelViewProps {
    shift: Shift;
    members: ShiftMemberStatus[];
    selectedSlotId: number | null;
    slotHasUpdates?: Record<number, boolean>;
    slotCandidateCounts?: Record<number, number>;
    slotStatusCounts?: Record<number, { interested: number; assigned: number; rejected: number; noResponse: number }>;
    offers: any[];
    showSlotSelector?: boolean;
    onSelectSlot: (slotId: number) => void;
    onReviewCandidate: (member: ShiftMemberStatus, shiftId: number, offer: any | null, slotId: number | null) => void;
    reviewLoadingId?: number | null;
    onBuzzWorker?: (offerId: number) => void;
    buzzLoadingOfferId?: number | null;
}

export default function CommunityLevelView({
    shift,
    members,
    selectedSlotId,
    slotHasUpdates,
    slotCandidateCounts,
    slotStatusCounts,
    offers,
    showSlotSelector = true,
    onSelectSlot,
    onReviewCandidate,
    reviewLoadingId,
    onBuzzWorker,
    buzzLoadingOfferId,
}: CommunityLevelViewProps) {
    const slots = (shift as any).slots || [];
    const multiSlots = !(shift as any).singleUserOnly && slots.length > 0;

    // Parent passes the selected-slot member list. Do not re-filter here; slot field
    // names vary between API payloads and double-filtering can freeze/empty the view.
    const slotMembers = dedupeMembers(members);

    // Categorize members by status
    const interested = slotMembers.filter((m) => m.status === 'interested');
    const assigned = slotMembers.filter((m) => m.status === 'accepted');
    const rejected = slotMembers.filter((m) => m.status === 'rejected');
    const noResponse = slotMembers.filter((m) => m.status === 'no_response');

    const getOfferForMember = (member: ShiftMemberStatus) => {
        const offer = findOfferForMemberInShift(offers, member, selectedSlotId);
        // If multi-slot, lock to the selected slot; otherwise use null
        return { offer, slotId: multiSlots ? selectedSlotId : null };
    };

    return (
        <ScrollView contentContainerStyle={styles.container}>
            {/* Slot Selector for multi-slot shifts */}
            {showSlotSelector && multiSlots && (
                <SlotSelector
                    slots={slots}
                    selectedSlotId={selectedSlotId}
                    onSelectSlot={onSelectSlot}
                    slotHasUpdates={slotHasUpdates}
                    slotCandidateCounts={slotCandidateCounts}
                    slotStatusCounts={slotStatusCounts}
                />
            )}

            <View style={styles.dividerContainer}>
                <Divider style={styles.divider} />
                <Surface style={styles.dividerChip} elevation={1}>
                    <Store size={18} color={themed('#059669', colors.status.green.fg)} />
                    <Text style={styles.dividerChipText}>Your network</Text>
                </Surface>
                <Divider style={styles.divider} />
            </View>

            <Text style={styles.dividerChipText}>
                Internal candidates reached through {getShiftAudienceLevel((shift as any).visibility)?.reach ?? 'your pharmacy network'}.
            </Text>
            <View style={styles.grid}>
                <StatusCard
                    title="Interested"
                    members={interested}
                    icon="account-check"
                    color="success"
                    shiftId={shift.id}
                    onReviewCandidate={onReviewCandidate}
                    getOfferForMember={getOfferForMember}
                    reviewLoadingId={reviewLoadingId}
                    onBuzzWorker={onBuzzWorker}
                    buzzLoadingOfferId={buzzLoadingOfferId}
                />
                <StatusCard
                    title="Assigned"
                    members={assigned}
                    icon="check-circle"
                    color="info"
                    shiftId={shift.id}
                    onReviewCandidate={onReviewCandidate}
                    getOfferForMember={getOfferForMember}
                    reviewLoadingId={reviewLoadingId}
                />
                <StatusCard
                    title="No reply"
                    members={noResponse}
                    icon="account-remove"
                    color="error"
                    shiftId={shift.id}
                    onReviewCandidate={onReviewCandidate}
                    getOfferForMember={getOfferForMember}
                    reviewLoadingId={reviewLoadingId}
                />
                <StatusCard
                    title="Rejected"
                    members={rejected}
                    icon="clock-outline"
                    color="warning"
                    shiftId={shift.id}
                    onReviewCandidate={onReviewCandidate}
                    getOfferForMember={getOfferForMember}
                    reviewLoadingId={reviewLoadingId}
                />
            </View>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: {
        padding: space.md,
        gap: space.md,
    },
    dividerContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        marginVertical: space.sm,
    },
    divider: {
        flex: 1,
    },
    dividerChip: {
        backgroundColor: themed('#ECFDF5', colors.status.green.bg),
        borderWidth: 1,
        borderColor: themed('#A7F3D0', colors.border),
        borderRadius: radius.pill,
        paddingHorizontal: space.md,
        paddingVertical: 6,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.xs + 2,
    },
    dividerChipText: {
        color: themed('#065F46', colors.status.green.fg),
        fontSize: 13,
        fontWeight: '800',
    },
    grid: {
        gap: space.md,
    },
});
