import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ContentState } from '@/components/ui/ContentState';
import { colors, space } from '@/constants/tokens';
import ActiveShiftsPage from '@/roles/shared/shifts/ActiveShiftsPage';
import { useShiftSurface } from '@/roles/shared/shifts/useShiftSurface';
import { buildActiveShiftsScopeKey, positiveShiftLinkId } from '@/roles/shared/shifts/ActiveShiftsPage/utils/activeShiftRuntime';

/**
 * Backward-compatible owner route.
 *
 * Candidate review is owned by ActiveShiftsPage, which is the mobile counterpart
 * of the web Active Shifts flow. Keeping this route as a thin alias prevents a
 * second candidate implementation from drifting away from the canonical
 * ShiftInterest/member-status/offer workflows.
 */
export default function ShiftApplicationsRoute() {
    const router = useRouter();
    const { id } = useLocalSearchParams<{ id?: string | string[] }>();
    const shiftId = typeof id === 'string' ? positiveShiftLinkId(id) : null;
    const surface = useShiftSurface();

    if (shiftId === null) {
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                <View style={styles.messageContainer}>
                    <ContentState
                        kind="empty"
                        title="This shift link can’t be opened"
                        description="Open Active shifts to find the shift and its applicants."
                        actionLabel="Open active shifts"
                        onAction={() => router.replace('/owner/shifts?section=active')}
                    />
                </View>
            </SafeAreaView>
        );
    }

    const scopeKey = buildActiveShiftsScopeKey(surface.scopeKey, shiftId);
    return <ActiveShiftsPage key={scopeKey} shiftId={shiftId} title="Candidate Responses" />;
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.surfaceBg,
    },
    messageContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: space.xl,
    },
});
