// The worker's Shift Centre: Confirmed (native). Same content and actions as web MyConfirmedShiftsPage.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { Store } from 'lucide-react-native';
import { fetchMyConfirmedShifts, type Shift } from '@chemisttasker/shared-core';
import { ContentState } from '@/components/ui';
import { colors, radius, space } from '@/constants/tokens';
import { useWorkspace } from '@/context/WorkspaceContext';
import { filterWorkerShiftsByWorkspace } from './HistoryShiftsView';
import { workerBookingReadFailure } from './shiftsScreenLogic';
import { useShiftSurface } from './useShiftSurface';
import { BookedShiftsState, PharmacyDetailsDialog, WorkerBookedShiftCard } from './WorkerBookedShifts';

export default function WorkerConfirmedShiftsView() {
  const surface = useShiftSurface();
  const { selectedPharmacyId } = useWorkspace();
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<ReturnType<typeof workerBookingReadFailure> | null>(null);
  const [pharmacy, setPharmacy] = useState<Shift['pharmacyDetail'] | null>(null);
  const loadGenRef = useRef(0);

  const loadShifts = useCallback(async (isRefresh = false) => {
    const gen = ++loadGenRef.current;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await fetchMyConfirmedShifts();
      if (gen !== loadGenRef.current) return;
      if (!Array.isArray(data)) {
        setError('connection');
        return;
      }
      setShifts((prev) => (prev.length === 0 && data.length === 0 ? prev : data));
      setError(null);
    } catch (err) {
      if (gen !== loadGenRef.current) return;
      const failure = workerBookingReadFailure(err);
      if (failure === 'access') {
        setShifts([]);
        setPharmacy(null);
      }
      setError(failure);
    } finally {
      if (gen === loadGenRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      loadGenRef.current++;
    };
  }, [surface.scopeKey]);

  useEffect(() => {
    void loadShifts();
  }, [loadShifts]);

  const displayedShifts = filterWorkerShiftsByWorkspace(shifts, surface.workspace, selectedPharmacyId);

  if (!loading && error === 'access') {
    return (
      <ContentState
        kind="forbidden"
        title="Confirmed shifts are not available"
        description="Check you're in the right account or workspace, then check access again."
        actionLabel="Check access again"
        onAction={() => void loadShifts()}
      />
    );
  }

  if (!loading && error && displayedShifts.length === 0) {
    return (
      <ContentState
        kind="error"
        title="Could not load confirmed shifts"
        description="Try again to check your confirmed shifts."
        onAction={() => void loadShifts()}
      />
    );
  }

  return (
    <View style={{ flex: 1 }}>
      {loading && displayedShifts.length === 0 ? (
        <ContentState kind="loading" />
      ) : displayedShifts.length === 0 ? (
        <BookedShiftsState mode="confirmed" loading={false} />
      ) : (
        <ScrollView
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadShifts(true)} />}
        >
          {error ? (
            <View style={styles.refreshNotice}>
              <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.refreshNoticeText}>
                Could not refresh confirmed shifts. Showing the last loaded details.
              </Text>
              <Button
                mode="outlined"
                disabled={refreshing}
                loading={refreshing}
                onPress={() => void loadShifts(true)}
                contentStyle={styles.actionBtn}
              >
                Refresh
              </Button>
            </View>
          ) : null}
          {displayedShifts.map((shift) => (
            <WorkerBookedShiftCard
              key={shift.id}
              shift={shift}
              mode="confirmed"
              actions={
                <Button
                  mode="contained"
                  icon={({ size, color }) => <Store size={size} color={color} />}
                  disabled={!shift.pharmacyDetail}
                  onPress={() => setPharmacy(shift.pharmacyDetail)}
                  style={styles.actionBtn}
                >
                  Pharmacy details
                </Button>
              }
            />
          ))}
        </ScrollView>
      )}
      <PharmacyDetailsDialog pharmacy={pharmacy ?? null} onDismiss={() => setPharmacy(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: space.md, gap: space.md, paddingBottom: 40 },
  refreshNotice: { gap: space.sm, padding: space.md, borderRadius: radius.card, backgroundColor: colors.status.amber.bg },
  refreshNoticeText: { color: colors.status.amber.fg },
  actionBtn: { minHeight: 44, justifyContent: 'center' },
});
