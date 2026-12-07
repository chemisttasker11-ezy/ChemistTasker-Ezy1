import React, { useRef } from 'react';
import { Alert, Box, Button, Stack } from '@mui/material';
import { CircleCheck, Clock, UserCheck, UserX, Users } from 'lucide-react';
import { EscalationLevelKey, Shift, ShiftMemberStatus } from '@chemisttasker/shared-core';
import { StatusCard } from './StatusCard';
import { SlotSelector } from './SlotSelector';
import { SourceSection } from '../../../../shiftCenter/ShiftCentreParts';
import { dedupeMembers, findOfferForMemberInShift } from '../../utils/candidateHelpers';
import type { MemberSlotIssue } from '../../types';

interface CommunityLevelViewProps {
    shift: Shift;
    members: ShiftMemberStatus[];
    selectedSlotId: number | null;
    slotHasUpdates?: Record<number, boolean>;
    slotCandidateCounts?: Record<number, number>;
    slotStatusCounts?: Record<number, { interested: number; assigned: number; rejected: number; noResponse: number }>;
    offers: any[];
    slotResponseIssues?: Record<number, 'incomplete' | 'checking'>;
    responseIssues?: { level: EscalationLevelKey; issue: MemberSlotIssue; label: string }[];
    onRetryResponses?: (level: EscalationLevelKey) => void;
    showSlotSelector?: boolean;
    /** Audiences already reached inside the poster's own network, e.g. ["My Pharmacy", "Favourites"]. */
    audienceLabels?: string[];
    onSelectSlot: (slotId: number) => void;
    onReviewCandidate: (member: ShiftMemberStatus, shiftId: number, offer: any | null, slotId: number | null) => void;
    reviewLoadingId?: number | null;
    onBuzzWorker?: (offerId: number) => void;
    buzzLoadingOfferId?: number | null;
}

export const CommunityLevelView: React.FC<CommunityLevelViewProps> = ({
    shift,
    members,
    selectedSlotId,
    slotHasUpdates,
    slotCandidateCounts,
    slotStatusCounts,
    offers,
    slotResponseIssues,
    responseIssues = [],
    onRetryResponses,
    showSlotSelector = true,
    audienceLabels,
    onSelectSlot,
    onReviewCandidate,
    reviewLoadingId,
    onBuzzWorker,
    buzzLoadingOfferId,
}) => {
    const slots = (shift as any).slots || [];
    const multiSlots = !(shift as any).singleUserOnly && slots.length > 0;
    const responsesRegion = useRef<HTMLElement | null>(null);
    const countKnown = responseIssues.length === 0;

    // Parent passes the selected-slot member list. Do not re-filter here; slot field
    // names vary between API payloads and double-filtering can freeze/empty the view.
    const slotMembers = dedupeMembers(members);

    const interested = slotMembers.filter((m) => m.status === 'interested');
    const assigned = slotMembers.filter((m) => m.status === 'accepted');
    const rejected = slotMembers.filter((m) => m.status === 'rejected');
    const noResponse = slotMembers.filter((m) => m.status === 'no_response');

    const getOfferForMember = (member: ShiftMemberStatus) => {
        const offer = findOfferForMemberInShift(offers, member, selectedSlotId);
        // If multi-slot, lock to the selected slot; otherwise use null
        return { offer, slotId: multiSlots ? selectedSlotId : null };
    };

    const reached = audienceLabels && audienceLabels.length > 0 ? audienceLabels.join(', ') : 'your team';
    const shared = { shiftId: shift.id, onReviewCandidate, getOfferForMember, reviewLoadingId, countKnown };

    return (
        <Stack spacing={3}>
            {showSlotSelector && multiSlots && (
                <SlotSelector
                    slots={slots}
                    selectedSlotId={selectedSlotId}
                    onSelectSlot={onSelectSlot}
                    slotHasUpdates={slotHasUpdates}
                    slotCandidateCounts={slotCandidateCounts}
                    slotStatusCounts={slotStatusCounts}
                    slotResponseIssues={slotResponseIssues}
                />
            )}

            <SourceSection
                title="Your network"
                subtitle={`Internal candidates reached through ${reached}.`}
                tone="violet"
                icon={<Users />}
                count={slotMembers.length}
                countKnown={countKnown}
                hint={{
                    title: 'Internal candidates',
                    body: 'People already connected to you: your team, favourites, chain or organisation. Their names are always visible.',
                }}
            >
                <Box component={onRetryResponses ? 'section' : 'div'}
                    aria-label={onRetryResponses ? 'Internal candidate responses' : undefined}
                    tabIndex={onRetryResponses ? -1 : undefined} ref={onRetryResponses ? responsesRegion : undefined}
                    sx={{ '&:focus-visible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: 2, borderRadius: '12px' } }}>
                    {!countKnown && <Stack spacing={1} sx={{ mb: slotMembers.length ? 1.5 : 0 }}>
                        {responseIssues.map(({ level, issue, label }) => (
                            <Alert key={level} severity={issue === 'checking' ? 'info' : 'warning'}
                                role={issue === 'checking' ? 'status' : 'alert'}
                                sx={{
                                    flexWrap: 'wrap',
                                    '& .MuiAlert-action': { alignItems: 'center', py: 0 },
                                    '& .MuiAlert-icon': { opacity: 1, color: issue === 'checking' ? 'var(--ct-tone-blue-fg)' : 'var(--ct-status-amber-fg)' },
                                }}
                                action={issue === 'retryable' && onRetryResponses && (
                                    <Button color="inherit" disableFocusRipple
                                        aria-label={`Retry candidate responses for ${label}`}
                                        sx={{ minHeight: 44, '&.Mui-focusVisible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: 2 } }}
                                        onClick={() => {
                                            responsesRegion.current?.focus({ preventScroll: true });
                                            onRetryResponses(level);
                                        }}>Retry responses</Button>
                                )}>
                                {issue === 'checking' ? `Checking responses from ${label}…`
                                    : issue === 'unavailable' ? `Responses from ${label} aren’t available for this date.`
                                        : `Couldn’t check responses from ${label} for this date.`}
                            </Alert>
                        ))}
                    </Stack>}
                    {(countKnown || slotMembers.length > 0) && <Box
                        sx={{
                            display: 'grid',
                            // Sized by the card, not the window: 1, 2 or 4 columns.
                            gridTemplateColumns: 'minmax(0, 1fr)',
                            '@container (min-width: 540px)': { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
                            '@container (min-width: 960px)': { gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' },
                            gap: 1.5,
                            alignItems: 'stretch',
                        }}
                    >
                        {(countKnown || interested.length > 0) && <StatusCard
                            title="Interested"
                            helper="Said yes. Review and assign."
                            emptyText="No one has responded yet."
                            members={interested}
                            icon={<UserCheck />}
                            tone="cyan"
                            actionable
                            onBuzzWorker={onBuzzWorker}
                            buzzLoadingOfferId={buzzLoadingOfferId}
                            {...shared}
                        />}
                        {(countKnown || assigned.length > 0) && <StatusCard
                            title="Assigned"
                            helper="Booked for this date."
                            emptyText="No one assigned yet."
                            members={assigned}
                            icon={<CircleCheck />}
                            tone="green"
                            {...shared}
                        />}
                        {(countKnown || noResponse.length > 0) && <StatusCard
                            title="No reply"
                            helper="Notified, has not answered."
                            emptyText="Everyone notified has replied."
                            members={noResponse}
                            icon={<Clock />}
                            tone="amber"
                            {...shared}
                        />}
                        {(countKnown || rejected.length > 0) && <StatusCard
                            title="Rejected"
                            helper="You turned them down."
                            emptyText="No one rejected."
                            members={rejected}
                            icon={<UserX />}
                            tone="red"
                            {...shared}
                        />}
                    </Box>}
                </Box>
            </SourceSection>
        </Stack>
    );
};
