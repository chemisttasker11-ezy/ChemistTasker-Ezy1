import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ContentState } from '@/components/ui/ContentState';
import { colors, space } from '@/constants/tokens';
import ActiveShiftsPage from '@/roles/shared/shifts/ActiveShiftsPage';
import { useShiftSurface } from '@/roles/shared/shifts/useShiftSurface';
import { buildActiveShiftsScopeKey, positiveShiftLinkId } from '@/roles/shared/shifts/ActiveShiftsPage/utils/activeShiftRuntime';
import { shiftRoute } from '@/roles/shared/shifts/shiftSurface';

export default function ShiftDetailsScreen() {
    const { id } = useLocalSearchParams<{ id?: string }>();
    const shiftId = typeof id === 'string' ? positiveShiftLinkId(id) : null;
    const surface = useShiftSurface();
    const router = useRouter();
    const centre = surface.persona ? shiftRoute(surface.persona, {}) : null;

    if (shiftId == null) {
        return (
            <SafeAreaView style={styles.container} edges={['left', 'right']}>
                <View style={styles.messageContainer}>
                    <ContentState
                        kind="empty"
                        title="This shift link isn’t valid"
                        description="Open your Shift Centre to find the shift."
                        actionLabel={centre ? "Open Shift Centre" : undefined}
                        onAction={centre ? () => router.replace(centre as any) : undefined}
                    />
                </View>
            </SafeAreaView>
        );
    }

    const scopeKey = buildActiveShiftsScopeKey(surface.scopeKey, shiftId);
    return <ActiveShiftsPage key={scopeKey} shiftId={shiftId} title="Shift Details" />;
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
