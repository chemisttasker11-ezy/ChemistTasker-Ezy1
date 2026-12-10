import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Surface, Text } from 'react-native-paper';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { startDirectMessageByMembership, type MembershipDTO } from '@chemisttasker/shared-core';
import { fetchMembershipsForPharmacy } from '@/roles/shared/pharmacies/membershipApi';
import { useWorkspace } from '@/context/WorkspaceContext';
import { useRouter } from 'expo-router';
import LocumManager from '@/roles/shared/pharmacies/LocumManager';
import { surfaceTokens } from '@/roles/shared/pharmacies/types';
import { getMessageDetailRoute } from '@/utils/chatRoutes';
import { colors, touch } from '@/constants/tokens';
import { PharmacyRequired } from '@/features/parity/ParityUI';

const LOCUM_TYPES = new Set(['LOCUM', 'SHIFT_HERO']);
const getEmploymentType = (membership: MembershipDTO) =>
    String(((membership as any).employment_type ?? (membership as any).employmentType ?? '')).toUpperCase();

export default function ManageLocumsScreen() {
    const router = useRouter();
    const { selectedPharmacyId, selectedPharmacyName } = useWorkspace();
    const [memberships, setMemberships] = useState<MembershipDTO[]>([]);
    const loadGeneration = useRef(0);
    const [loadedScope, setLoadedScope] = useState<string>('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string>('');
    const [messagingMemberId, setMessagingMemberId] = useState<string | number | null>(null);

    const loadData = useCallback(async () => {
        const generation = ++loadGeneration.current;
        if (!selectedPharmacyId) {
            setMemberships([]);
            setLoadedScope('');
            setError('');
            setLoading(false);
            return;
        }

        setLoading(true);
        setError('');
        try {
            const membershipData = await fetchMembershipsForPharmacy(selectedPharmacyId);
            if (generation !== loadGeneration.current) return;
            setMemberships(Array.isArray(membershipData) ? (membershipData as MembershipDTO[]) : []);
            setLoadedScope(String(selectedPharmacyId));
        } catch {
            if (generation !== loadGeneration.current) return;
            setError('We couldn’t load locums. Try again.');
            setMemberships([]);
        } finally {
            if (generation === loadGeneration.current) setLoading(false);
        }
    }, [selectedPharmacyId]);

    useEffect(() => {
        void loadData();
        return () => { loadGeneration.current += 1; };
    }, [loadData]);

    // An old pharmacy's members must never render while a new scope hydrates.
    const scopedMemberships = loadedScope === String(selectedPharmacyId ?? '') ? memberships : [];

    const locumMemberships = useMemo(
        () => scopedMemberships.filter((membership) => LOCUM_TYPES.has(getEmploymentType(membership))),
        [scopedMemberships]
    );

    const handleMessageMember = useCallback(async (memberId: string | number) => {
        const membership = scopedMemberships.find((item) => String(item.id) === String(memberId));
        if (!membership) return;
        setMessagingMemberId(memberId);
        try {
            const room = await startDirectMessageByMembership(memberId, selectedPharmacyId ?? null);
            const userDetails = (membership as any).userDetails ?? (membership as any).user_details;
            const fullName = [userDetails?.firstName ?? userDetails?.first_name, userDetails?.lastName ?? userDetails?.last_name]
                .filter(Boolean)
                .join(' ');
            const invitedName = (membership as any).invitedName ?? (membership as any).invited_name;
            const name =
                invitedName ||
                fullName ||
                userDetails?.username ||
                'Chat';
            router.push({
                pathname: getMessageDetailRoute('OWNER', (room as any).id) as any,
                params: { id: (room as any).id, name },
            });
        } catch (e) {
            console.error('Failed to start locum chat', e);
        } finally {
            setMessagingMemberId(null);
        }
    }, [scopedMemberships, router, selectedPharmacyId]);

    if (loading) {
        return (
            <SafeAreaView style={styles.centered} edges={['left', 'right']}>
                <ActivityIndicator size="large" />
                <Text style={styles.helperText}>Loading locums...</Text>
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView style={styles.container} edges={['left', 'right']}>
            <View style={styles.header}>
                <Text variant="headlineSmall" style={styles.title}>Manage locums</Text>
                <Text variant="bodyMedium" style={styles.subtitle}>
                    {selectedPharmacyName || (selectedPharmacyId ? 'Selected pharmacy' : 'No pharmacy selected')}
                </Text>
            </View>

            {error ? (
                <Surface style={styles.errorBox} elevation={1}>
                    <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text>
                    <Button onPress={() => void loadData()}>Try again</Button>
                </Surface>
            ) : null}

            {!selectedPharmacyId ? (
                <View style={{ gap: 8 }}>
                    <PharmacyRequired />
                    <Button mode="outlined" contentStyle={{ minHeight: touch.min }} onPress={() => router.push('/owner/pharmacies')}>My pharmacies</Button>
                </View>
            ) : error || loadedScope !== String(selectedPharmacyId) ? null : (
                <>
                    <View style={styles.managerSection}>
                        <LocumManager
                            pharmacyId={String(selectedPharmacyId)}
                            memberships={locumMemberships}
                            onMembershipsChanged={loadData}
                            loading={loading}
                            pharmacyName={selectedPharmacyName || undefined}
                            onMessageMember={handleMessageMember}
                            messagingMemberId={messagingMemberId}
                        />
                    </View>
                </>
            )}
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: surfaceTokens.bgDark,
    },
    centered: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        backgroundColor: surfaceTokens.bgDark,
    },
    header: {
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 4,
    },
    title: {
        fontWeight: '700',
        color: surfaceTokens.text,
    },
    subtitle: {
        color: surfaceTokens.textMuted,
    },
    helperText: {
        color: surfaceTokens.textMuted,
    },
    managerSection: {
        flex: 1,
    },
    errorBox: {
        marginHorizontal: 16,
        marginTop: 12,
        padding: 12,
        borderRadius: 12,
        backgroundColor: colors.dangerSoftBg,
    },
    errorText: {
        color: colors.dangerText,
        marginBottom: 4,
    },
});
