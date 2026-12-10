// Pharmacy List View - Mobile
// Displays grid of pharmacy cards with Open, Edit, Delete actions

import React, { useEffect, useRef } from 'react';
import { Platform, View, StyleSheet, ScrollView, useWindowDimensions } from 'react-native';
import { Card, Text, Button, Surface, Icon, IconButton, Chip, Divider } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { PharmacyDTO, surfaceTokens } from './types';
import { colors, themed } from '@/constants/tokens';

type ClaimStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED';

type OwnerClaimRequest = {
    id: number;
    status: ClaimStatus;
    status_display?: string;
    message?: string | null;
    response_message?: string | null;
    pharmacy: {
        id: number;
        name: string;
        email: string | null;
    };
    organization: {
        id: number;
        name?: string | null;
    } | null;
    created_at: string;
    responded_at: string | null;
};

export type StaffCount = number | 'pending' | 'unavailable' | 'retrying';

interface PharmaciesListViewProps {
    pharmacies: PharmacyDTO[];
    staffCounts: Record<string, StaffCount>;
    onRetryStaffCount?: (pharmacyId: string, beforeRecovery: () => void) => void;
    loading?: boolean;
    showOwnerClaimsSection?: boolean;
    ownerClaims?: OwnerClaimRequest[];
    ownerClaimsLoading?: boolean;
    ownerClaimError?: string | null;
    ownerClaimCounts?: { pending: number; accepted: number };
    ownerClaimsExpanded?: boolean;
    onToggleOwnerClaims?: () => void;
    onRespondToClaim?: (claim: OwnerClaimRequest, action: ClaimStatus) => void;
    onOpenPharmacy: (pharmacyId: string) => void;
    onEditPharmacy?: (pharmacy: PharmacyDTO) => void;
    onDeletePharmacy?: (pharmacyId: string) => void;
    onAddPharmacy?: () => void;
}

export default function PharmaciesListView({
    pharmacies,
    staffCounts,
    onRetryStaffCount,
    loading = false,
    showOwnerClaimsSection = false,
    ownerClaims = [],
    ownerClaimsLoading = false,
    ownerClaimError = null,
    ownerClaimCounts = { pending: 0, accepted: 0 },
    ownerClaimsExpanded = false,
    onToggleOwnerClaims,
    onRespondToClaim,
    onOpenPharmacy,
    onEditPharmacy,
    onDeletePharmacy,
    onAddPharmacy,
}: PharmaciesListViewProps) {
    const { width, fontScale } = useWindowDimensions();
    const reflow = width <= 340 || fontScale >= 1.4;
    const openControls = useRef(new Map<string, React.ComponentRef<typeof Button>>());
    const restoreFocusTo = useRef<string | null>(null);
    useEffect(() => {
        const id = restoreFocusTo.current;
        restoreFocusTo.current = null;
        if (id !== null && Platform.OS === 'web' && typeof document !== 'undefined' && document.activeElement === document.body) {
            // Paper forwards its Button ref to the decorative Surface, not the press target.
            const container = openControls.current.get(id);
            if (container instanceof HTMLElement) container.querySelector<HTMLElement>('[role="button"], button')?.focus();
        }
    }, [staffCounts]);

    if (loading) {
        return (
            <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color={surfaceTokens.primary} />
                <Text style={styles.loadingText}>Loading pharmacies...</Text>
            </View>
        );
    }

    if (pharmacies.length === 0) {
        return (
            <View style={styles.emptyContainer}>
                {onRetryStaffCount ? (
                    <View style={styles.emptyDecorativeIcon} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                        <Icon source="domain" size={64} color={surfaceTokens.border} />
                    </View>
                ) : <IconButton icon="domain" size={64} iconColor={surfaceTokens.border} />}
                <Text style={styles.emptyTitle}>No pharmacies yet</Text>
                <Text style={styles.emptyText}>Add your first pharmacy to get started</Text>
                {onAddPharmacy && (
                    <Button mode="contained" onPress={onAddPharmacy} style={styles.addButton}>
                        Add Pharmacy
                    </Button>
                )}
            </View>
        );
    }

    return (
        <ScrollView
            style={styles.container}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
        >
            {showOwnerClaimsSection && (
                <Card style={styles.claimSectionCard} mode="outlined">
                    <Card.Content style={styles.claimSectionContent}>
                        <Text style={styles.claimSectionTitle}>Organization claim requests</Text>
                        <Text style={styles.claimSectionSubtitle}>
                            Organizations can request access to manage your pharmacies. Review and respond here.
                        </Text>
                        <View style={styles.claimCountRow}>
                            <Chip compact style={styles.pendingChip}>Pending: {ownerClaimCounts.pending}</Chip>
                            <Chip compact style={styles.acceptedChip}>Accepted: {ownerClaimCounts.accepted}</Chip>
                        </View>
                        <Button
                            mode="contained"
                            onPress={onToggleOwnerClaims}
                            style={styles.claimToggleButton}
                        >
                            {ownerClaimsExpanded ? 'Hide Requests' : 'View Requests'}
                        </Button>

                        {ownerClaimsExpanded && (
                            <View style={styles.claimList}>
                                {ownerClaimError ? (
                                    <Text style={styles.claimErrorText}>{ownerClaimError}</Text>
                                ) : ownerClaimsLoading ? (
                                    <View style={styles.claimLoadingRow}>
                                        <ActivityIndicator size="small" color={surfaceTokens.primary} />
                                        <Text style={styles.claimLoadingText}>Loading claim requests...</Text>
                                    </View>
                                ) : ownerClaims.length === 0 ? (
                                    <Text style={styles.claimEmptyText}>No claim requests at the moment.</Text>
                                ) : (
                                    ownerClaims.map((claim, index) => (
                                        <View key={claim.id}>
                                            <View style={styles.claimItem}>
                                                <View style={styles.claimItemHeader}>
                                                    <View style={styles.claimItemInfo}>
                                                        <Text style={styles.claimItemTitle}>{claim.pharmacy?.name || 'Untitled Pharmacy'}</Text>
                                                        <Text style={styles.claimItemMeta}>
                                                            Requested by {claim.organization?.name || 'Unknown organization'}
                                                        </Text>
                                                        <Text style={styles.claimItemMeta}>
                                                            {new Date(claim.created_at).toLocaleString()}
                                                        </Text>
                                                    </View>
                                                    <Chip
                                                        compact
                                                        style={[
                                                            styles.claimStatusChip,
                                                            claim.status === 'ACCEPTED'
                                                                ? styles.acceptedChip
                                                                : claim.status === 'REJECTED'
                                                                    ? styles.rejectedChip
                                                                    : styles.pendingChip,
                                                        ]}
                                                    >
                                                        {claim.status_display || claim.status}
                                                    </Chip>
                                                </View>

                                                {claim.message ? (
                                                    <Text style={styles.claimMessage}>"{claim.message}"</Text>
                                                ) : null}

                                                {claim.status !== 'PENDING' && claim.response_message ? (
                                                    <Text style={styles.claimResponseText}>Your response: {claim.response_message}</Text>
                                                ) : null}

                                                {claim.status === 'PENDING' && onRespondToClaim ? (
                                                    <View style={styles.claimActionRow}>
                                                        <Button mode="contained" onPress={() => onRespondToClaim(claim, 'ACCEPTED')}>
                                                            Approve
                                                        </Button>
                                                        <Button mode="outlined" textColor={surfaceTokens.error} onPress={() => onRespondToClaim(claim, 'REJECTED')}>
                                                            Reject
                                                        </Button>
                                                    </View>
                                                ) : null}
                                            </View>
                                            {index < ownerClaims.length - 1 ? <Divider style={styles.claimDivider} /> : null}
                                        </View>
                                    ))
                                )}
                            </View>
                        )}
                    </Card.Content>
                </Card>
            )}

            {pharmacies.map((pharmacy) => {
                const address = [pharmacy.street_address, pharmacy.suburb]
                    .filter(Boolean)
                    .join(', ');
                const staffCount = staffCounts[pharmacy.id];

                return (
                    <Card key={pharmacy.id} style={styles.card} mode="outlined">
                        <Card.Content style={[styles.cardContent, reflow && styles.compactCardContent]}>
                            {/* Icon */}
                            <Surface style={styles.iconContainer} elevation={0}>
                                {onRetryStaffCount ? (
                                    <View style={styles.decorativeIcon} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                                        <Icon source="domain" size={24} color={surfaceTokens.primary} />
                                    </View>
                                ) : <IconButton icon="domain" size={24} iconColor={surfaceTokens.primary} />}
                            </Surface>

                            {/* Info */}
                            <View style={styles.infoContainer}>
                                <Text style={styles.pharmacyName}>{pharmacy.name}</Text>
                                <Text style={styles.address}>
                                    {address}, {pharmacy.state} {pharmacy.postcode}
                                </Text>
                                {typeof staffCount === 'number' && staffCount > 0 ? (
                                    <Text style={styles.staffCount}>Staff: {staffCount}</Text>
                                ) : staffCount === 'pending' || staffCount === 'retrying' || staffCount === 'unavailable' ? (
                                    <>
                                        <Text accessibilityLiveRegion="polite" style={styles.staffCount}>
                                            {staffCount === 'unavailable' ? 'Staff count unavailable' : 'Checking staff count…'}
                                        </Text>
                                        {onRetryStaffCount && staffCount !== 'pending' ? (
                                            <Button mode="text" compact style={styles.retryStaffButton}
                                                accessibilityLabel={`Retry staff count for ${pharmacy.name}`}
                                                loading={staffCount === 'retrying'}
                                                disabled={staffCount === 'retrying' && Platform.OS !== 'web'}
                                                onPress={() => {
                                                    if (staffCount !== 'unavailable') return;
                                                    const origin = Platform.OS === 'web' && typeof document !== 'undefined'
                                                        ? document.activeElement : null;
                                                    onRetryStaffCount(pharmacy.id, () => {
                                                        if (origin?.matches(':focus-visible') && document.activeElement === origin) {
                                                            restoreFocusTo.current = pharmacy.id;
                                                        }
                                                    });
                                                }}>
                                                Retry count
                                            </Button>
                                        ) : null}
                                    </>
                                ) : null}
                            </View>

                            {/* Actions */}
                            <View style={[styles.actionsContainer, reflow && styles.compactActions]}>
                                <Button
                                    mode="outlined"
                                    compact
                                    onPress={() => onOpenPharmacy(pharmacy.id)}
                                    ref={onRetryStaffCount ? control => {
                                        if (control) openControls.current.set(pharmacy.id, control);
                                        else openControls.current.delete(pharmacy.id);
                                    } : undefined}
                                    style={styles.actionButton}
                                >
                                    Open
                                </Button>
                                {pharmacy.can_edit !== false && onEditPharmacy && (
                                    <Button
                                        mode="outlined"
                                        compact
                                        onPress={() => onEditPharmacy(pharmacy)}
                                        style={styles.actionButton}
                                    >
                                        Edit
                                    </Button>
                                )}
                                {pharmacy.can_edit !== false && onDeletePharmacy && (
                                    <Button
                                        mode="text"
                                        compact
                                        textColor={surfaceTokens.error}
                                        onPress={() => onDeletePharmacy(pharmacy.id)}
                                        style={styles.actionButton}
                                    >
                                        Delete
                                    </Button>
                                )}
                            </View>
                        </Card.Content>
                    </Card>
                );
            })}

            {onAddPharmacy && (
                <Button
                    mode="contained"
                    onPress={onAddPharmacy}
                    style={styles.fabButton}
                    icon="plus"
                >
                    Add Pharmacy
                </Button>
            )}
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: surfaceTokens.bgDark,
    },
    content: {
        padding: 16,
        paddingBottom: 32,
    },
    loadingContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: surfaceTokens.bgDark,
        gap: 12,
    },
    loadingText: {
        color: surfaceTokens.textMuted,
    },
    emptyContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: surfaceTokens.bgDark,
        padding: 32,
        gap: 12,
    },
    emptyTitle: {
        fontWeight: '600',
        color: colors.textStrong,
        fontSize: 18,
    },
    emptyText: {
        color: surfaceTokens.textMuted,
        textAlign: 'center',
        fontSize: 14,
    },
    addButton: {
        marginTop: 16,
    },
    card: {
        marginBottom: 12,
        backgroundColor: surfaceTokens.bg,
        borderColor: surfaceTokens.border,
        borderRadius: 12,
    },
    claimSectionCard: {
        marginBottom: 16,
        backgroundColor: surfaceTokens.bg,
        borderColor: surfaceTokens.border,
        borderRadius: 12,
    },
    claimSectionContent: {
        gap: 12,
    },
    claimSectionTitle: {
        fontWeight: '700',
        color: colors.textStrong,
        fontSize: 18,
    },
    claimSectionSubtitle: {
        color: surfaceTokens.textMuted,
        fontSize: 13,
        lineHeight: 18,
    },
    claimCountRow: {
        flexDirection: 'row',
        gap: 8,
        flexWrap: 'wrap',
    },
    claimToggleButton: {
        alignSelf: 'flex-start',
    },
    claimList: {
        gap: 12,
    },
    claimLoadingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    claimLoadingText: {
        color: surfaceTokens.textMuted,
    },
    claimErrorText: {
        color: surfaceTokens.error,
        fontSize: 13,
    },
    claimEmptyText: {
        color: surfaceTokens.textMuted,
        fontSize: 13,
    },
    claimItem: {
        gap: 8,
        paddingVertical: 4,
    },
    claimItemHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        gap: 8,
    },
    claimItemInfo: {
        flex: 1,
        gap: 3,
    },
    claimItemTitle: {
        fontWeight: '600',
        color: colors.textStrong,
        fontSize: 15,
    },
    claimItemMeta: {
        color: surfaceTokens.textMuted,
        fontSize: 12,
    },
    claimStatusChip: {
        alignSelf: 'flex-start',
    },
    claimMessage: {
        color: themed('#374151', colors.textSecondary),
        fontSize: 13,
        fontStyle: 'italic',
    },
    claimResponseText: {
        color: surfaceTokens.textMuted,
        fontSize: 13,
    },
    claimActionRow: {
        flexDirection: 'row',
        gap: 8,
        flexWrap: 'wrap',
    },
    claimDivider: {
        marginVertical: 4,
    },
    acceptedChip: {
        backgroundColor: 'rgba(16, 185, 129, 0.12)',
    },
    pendingChip: {
        backgroundColor: 'rgba(245, 158, 11, 0.12)',
    },
    rejectedChip: {
        backgroundColor: 'rgba(239, 68, 68, 0.12)',
    },
    cardContent: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 12,
        padding: 16,
    },
    compactCardContent: {
        flexWrap: 'wrap',
    },
    compactActions: {
        width: '100%',
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'flex-end',
    },
    iconContainer: {
        backgroundColor: surfaceTokens.hover,
        borderRadius: 8,
        padding: 4,
    },
    decorativeIcon: {
        width: 40, height: 40, margin: 6, alignItems: 'center', justifyContent: 'center',
    },
    emptyDecorativeIcon: {
        width: 80, height: 80, margin: 6, alignItems: 'center', justifyContent: 'center',
    },
    infoContainer: {
        flex: 1,
        gap: 4,
    },
    pharmacyName: {
        fontWeight: '600',
        color: colors.textStrong,
        fontSize: 16,
    },
    address: {
        color: surfaceTokens.textMuted,
        fontSize: 13,
    },
    staffCount: {
        color: surfaceTokens.textMuted,
        fontSize: 12,
    },
    retryStaffButton: {
        alignSelf: 'flex-start',
    },
    actionsContainer: {
        flexDirection: 'column',
        gap: 8,
        alignItems: 'flex-end',
    },
    actionButton: {
        minWidth: 70,
    },
    fabButton: {
        marginTop: 16,
    },
});
