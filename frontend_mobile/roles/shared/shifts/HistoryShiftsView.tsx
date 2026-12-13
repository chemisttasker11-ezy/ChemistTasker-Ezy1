import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { historyShiftCopyHref } from './historyShiftCopyRoute';
import { BookingHistorySections } from './BookingHistoryOutcomes';
import {
  Button,
  Portal,
  Snackbar,
  Text,
  TextInput,
} from 'react-native-paper';
import { Dialog } from '@/components/ui/Dialog';
import { BrandActivityIndicator as ActivityIndicator } from '@/components/ui/BrandActivityIndicator';
import { Star } from 'lucide-react-native';
import {
    createRatingService,
    getRepeatWorkPrompt,
    submitRepeatWorkResponse,
    fetchHistoryShifts,
    fetchMyRatingForTargetService,
    type Shift,
    type ShiftUser,
    viewAssignedShiftProfileService,
} from '@chemisttasker/shared-core';
import { ContentState } from '@/components/ui';
import { colors, radius, space } from '@/constants/tokens';
import { filterShiftsByPharmacy } from './ConfirmedShiftsView';
import OwnerAssignedShiftBoard from './OwnerAssignedShiftBoard';
import {
    createInitialRatingState,
    isRatingSaveDisabled,
    shouldApplyRatingResponse,
} from './shiftsScreenLogic';
import { useShiftSurface } from './useShiftSurface';
import { WorkerProfileDialog } from './WorkerProfileDialog';
import PharmacyWorkerBlockControl from '@/features/ratings/PharmacyWorkerBlockControl';
import { getSessionGeneration } from '@/utils/authSession';

export {
    createInitialRatingState,
    isRatingSaveDisabled,
    shouldApplyRatingResponse,
};

export function filterWorkerShiftsByWorkspace(
    shifts: Shift[],
    workspace: string | null,
    selectedPharmacyId: number | null,
): Shift[] {
    if (!Array.isArray(shifts)) return [];
    if (workspace === 'internal' && selectedPharmacyId != null) {
        return filterShiftsByPharmacy(shifts, selectedPharmacyId);
    }
    return shifts;
}

function bookingPharmacyId(shift: Shift): number | null {
    const legacy = shift as Shift & { pharmacy_id?: unknown; pharmacyId?: unknown };
    const raw: unknown = shift.pharmacyDetail?.id ?? legacy.pharmacy_id ?? legacy.pharmacyId ?? shift.pharmacy;
    const value = typeof raw === 'object' && raw !== null && 'id' in raw ? raw.id : raw;
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))) return null;
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export default function HistoryShiftsView() {
    const surface = useShiftSurface();
    const { user, hasCapability } = useAuth();
    const router = useRouter();
    const scopedPharmacyId = surface.scopedPharmacyId;
    const session = getSessionGeneration();
    const scope = `${surface.scopeKey}:${user?.id ?? 'signed-out'}:${session}`;
    const liveScope = useRef(scope);
    liveScope.current = scope;
    const mounted = useRef(true);

    const [shifts, setShifts] = useState<Shift[]>([]);
    const [shiftsScope, setShiftsScope] = useState(scope);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [snackbar, setSnackbar] = useState<string>('');

    const [profileDialog, setProfileDialog] = useState(false);
    const [profile, setProfile] = useState<ShiftUser | null>(null);
    const [profileContext, setProfileContext] = useState<{
        scope: string; pharmacyId: number | null; pharmacyName: string; workerId: number;
    } | null>(null);
    const visibleShifts = shiftsScope === scope ? shifts : [];
    const showProfile = profileDialog && profileContext?.scope === scope;

    const [ratingDialog, setRatingDialog] = useState(false);
    const [ratingScope, setRatingScope] = useState<string | null>(null);
    const [ratingState, setRatingState] = useState(() => createInitialRatingState<number>(null));
    const ratingTargetIdRef = useRef<number | null>(null);
    const [repeatPrompt, setRepeatPrompt] = useState<Awaited<ReturnType<typeof getRepeatWorkPrompt>> | null>(null);
    const [repeatAnswer, setRepeatAnswer] = useState<boolean | null>(null);

    const loadGenRef = useRef(0);
    const profileGenRef = useRef(0);
    const ratingGenRef = useRef(0);
    const saveGenRef = useRef(0);
    const savingRef = useRef(false);
    const scopeCurrent = () => mounted.current && liveScope.current === scope && session === getSessionGeneration();

    const copyFocused = useRef(false);
    const copyNavigating = useRef(false);
    const copyLive = useRef({ surface, hasCapability, userId: user?.id, visibleShifts });
    copyLive.current = { surface, hasCapability, userId: user?.id, visibleShifts };
    useFocusEffect(useCallback(() => {
        copyFocused.current = true;
        copyNavigating.current = false;
        return () => { copyFocused.current = false; };
    }, [scope]));

    const copyHrefFor = (shift: Shift) => {
        const current = copyLive.current;
        const pharmacyId = bookingPharmacyId(shift);
        if (current.userId == null || !pharmacyId || shift.canCopyForNewPost !== true ||
            !current.visibleShifts.includes(shift) || !current.hasCapability?.('MANAGE_ROSTER', pharmacyId)) return null;
        return historyShiftCopyHref(current.surface, shift.id, pharmacyId);
    };
    const copyShift = (shift: Shift) => {
        if (!scopeCurrent() || !copyFocused.current || copyNavigating.current) return;
        const href = copyHrefFor(shift);
        if (!href) return;
        copyNavigating.current = true;
        router.push(href);
    };

    const closeSnackbar = () => setSnackbar('');

    const loadShifts = useCallback(async () => {
        const gen = ++loadGenRef.current;
        if (!mounted.current || liveScope.current !== scope || session !== getSessionGeneration()) return;
        setShifts([]); // Do not show data from the previous pharmacy on load failure.
        setShiftsScope(scope);
        setLoading(true);
        setError(null);
        try {
            const data = await fetchHistoryShifts();
            if (!mounted.current || gen !== loadGenRef.current || liveScope.current !== scope || session !== getSessionGeneration()) return;
            const filtered = filterShiftsByPharmacy(data, scopedPharmacyId);
            setShifts((prev) => (filtered.length === 0 && prev.length === 0 ? prev : filtered));
        } catch (err: any) {
            if (!mounted.current || gen !== loadGenRef.current || liveScope.current !== scope || session !== getSessionGeneration()) return;
            const msg = err?.response?.data?.detail || err?.message || 'Failed to load history shifts';
            setError(msg);
            setSnackbar(msg);
        } finally {
            if (mounted.current && gen === loadGenRef.current && liveScope.current === scope && session === getSessionGeneration()) {
                setLoading(false);
            }
        }
    }, [scopedPharmacyId, scope, session]);

    useEffect(() => {
        mounted.current = true;
        setRatingDialog(false);
        setRatingScope(null);
        setRatingState(createInitialRatingState<number>(null));
        savingRef.current = false;
        void loadShifts();
        return () => {
            mounted.current = false;
            loadGenRef.current++;
            profileGenRef.current++;
            ratingGenRef.current++;
            saveGenRef.current++;
            ratingTargetIdRef.current = null;
        };
    }, [loadShifts]);

    const closeProfileDialog = useCallback(() => {
        profileGenRef.current++;
        setProfileDialog(false);
        setProfile(null);
        setProfileContext(null);
    }, []);

    const closeRatingDialog = useCallback(() => {
        ratingGenRef.current++;
        saveGenRef.current++;
        ratingTargetIdRef.current = null;
        setRatingDialog(false);
        setRatingScope(null);
        setRatingState(createInitialRatingState<number>(null));
    }, []);

    const openProfile = async (shiftId: number, slotId: number | null, userId: number) => {
        if (!mounted.current || liveScope.current !== scope || session !== getSessionGeneration()) return;
        const shift = visibleShifts.find(row => row.id === shiftId);
        if (!shift) return;
        const pharmacyId = bookingPharmacyId(shift);
        const gen = ++profileGenRef.current;
        setProfile(null);
        setProfileContext(null);
        try {
            const result = await viewAssignedShiftProfileService({
                type: 'history',
                shiftId,
                slotId: slotId ?? undefined,
                userId,
            });
            if (!mounted.current || gen !== profileGenRef.current || liveScope.current !== scope || session !== getSessionGeneration()) return;
            if (result.id !== userId) throw new Error('The selected worker profile could not be confirmed.');
            setProfile(result);
            setProfileContext({ scope, workerId: userId,
                pharmacyId,
                pharmacyName: shift.pharmacyDetail?.name || '' });
            setProfileDialog(true);
        } catch (err: any) {
            if (!mounted.current || gen !== profileGenRef.current || liveScope.current !== scope || session !== getSessionGeneration()) return;
            setSnackbar(err?.response?.data?.detail || 'Failed to load profile');
        }
    };

    const openRateWorker = async (workerUserId: number) => {
        if (!scopeCurrent()) return;
        const gen = ++ratingGenRef.current;
        const current = () => scopeCurrent()
            && shouldApplyRatingResponse(ratingGenRef.current, gen, ratingTargetIdRef.current, workerUserId);
        setRatingScope(scope);
        ratingTargetIdRef.current = workerUserId;
        setRatingState(createInitialRatingState(workerUserId));
        setRepeatPrompt(null);
        setRepeatAnswer(null);
        setRatingDialog(true);

        try {
            const prompt = await getRepeatWorkPrompt({ target_type: 'worker', target_id: workerUserId });
            if (!current()) return;
            const existing = prompt.mode === 'initial' ? await fetchMyRatingForTargetService({ targetType: 'worker', targetId: workerUserId }) : null;
            if (!current()) return;
            setRepeatPrompt(prompt);
            if (existing) {
                setRatingState((prev) => ({
                    ...prev,
                    loading: false,
                    stars: existing.stars || 0,
                    comment: existing.comment || '',
                    error: null,
                }));
            } else {
                setRatingState((prev) => ({
                    ...prev,
                    loading: false,
                    stars: 0,
                    comment: '',
                    error: null,
                }));
            }
        } catch (err: any) {
            if (!current()) return;
            const msg = err?.response?.data?.detail || err?.message || 'Failed to load existing rating';
            setRatingState((prev) => ({
                ...prev,
                loading: false,
                error: msg,
                stars: 0,
                comment: '',
            }));
            setSnackbar(msg);
        }
    };

    const saveRating = async () => {
        if (!scopeCurrent() || ratingScope !== scope) return;
        const targetId = ratingTargetIdRef.current;
        if (!targetId || savingRef.current || (!repeatPrompt || repeatPrompt.mode === 'complete' || (repeatPrompt.mode === 'followup' ? ratingState.loading || ratingState.saving || Boolean(ratingState.error) || repeatAnswer === null : isRatingSaveDisabled({ loading: ratingState.loading, saving: ratingState.saving, stars: ratingState.stars, hasError: Boolean(ratingState.error) })))) return;
        savingRef.current = true;
        const gen = ++saveGenRef.current;
        setRatingState((prev) => ({ ...prev, saving: true }));
        try {
            if (repeatPrompt?.mode === 'followup' && repeatAnswer !== null) await submitRepeatWorkResponse({ target_type: 'worker', target_id: targetId, assignment_id: repeatPrompt.assignment_id, would_work_again: repeatAnswer });
            else await createRatingService({
                direction: 'OWNER_TO_WORKER',
                ratee_user: targetId,
                stars: ratingState.stars,
                comment: ratingState.comment,
            });
            if (!scopeCurrent() || saveGenRef.current !== gen || ratingTargetIdRef.current !== targetId) return;
            setSnackbar('Rating saved successfully!');
            closeRatingDialog();
        } catch (err: any) {
            if (!scopeCurrent() || saveGenRef.current !== gen || ratingTargetIdRef.current !== targetId) return;
            setSnackbar(err?.response?.data?.detail || err?.message || 'Failed to save rating');
        } finally {
            if (scopeCurrent()) savingRef.current = false;
            if (scopeCurrent() && saveGenRef.current === gen) {
                setRatingState((prev) => ({ ...prev, saving: false }));
            }
        }
    };

    const historyError = shiftsScope === scope && !loading && error && shifts.length === 0;

    return (
        <>
            <View style={styles.pageHeader}>
                <Text style={styles.pageTitle}>Shift History</Text>
                <Text style={styles.pageSubtitle}>Review completed shifts and rate assigned team members</Text>
            </View>

            <BookingHistorySections side="pharmacy" scopeKey={surface.scopeKey} pharmacyId={scopedPharmacyId}
                enabled={surface.ready && surface.canManageShifts}>
                {historyError ? (
                    <ContentState kind="error" title="Could not load shift history" description={error}
                        onAction={() => void loadShifts()} />
                ) : (
                    <OwnerAssignedShiftBoard
                        title="Shift History"
                        shifts={visibleShifts}
                        loading={loading || shiftsScope !== scope}
                        emptyText="No past shifts found."
                        mode="history"
                        canCopyShift={shift => Boolean(copyHrefFor(shift))}
                        onCopyShift={copyShift}
                        onViewAssigned={openProfile}
                        onRateAssigned={openRateWorker}
                    />
                )}
            </BookingHistorySections>

            <WorkerProfileDialog
                visible={showProfile}
                loading={false}
                profile={profile}
                onDismiss={closeProfileDialog}
                canMessage={false}
                persona={surface.persona}
                privateControls={showProfile && profileContext?.pharmacyId ? <PharmacyWorkerBlockControl
                    pharmacyId={profileContext.pharmacyId} workerId={profileContext.workerId}
                    pharmacyName={profileContext.pharmacyName} /> : null}
            />

            <Portal>
                <Dialog visible={ratingDialog && ratingScope === scope} onDismiss={closeRatingDialog} style={{ borderRadius: radius.card }}>
                    <Dialog.Title>Review Assigned Team Member</Dialog.Title>
                    <Dialog.Content>
                        {ratingState.loading ? (
                            <View style={styles.centered}>
                                <ActivityIndicator color={colors.primary} />
                            </View>
                        ) : ratingState.error ? (
                            <ContentState
                                kind="error"
                                title="Could not load rating"
                                description={ratingState.error}
                                actionLabel="Try again"
                                onAction={() => ratingTargetIdRef.current != null && void openRateWorker(ratingTargetIdRef.current)}
                            />
                        ) : repeatPrompt?.mode === 'followup' ? (
                            <View style={{ gap: space.sm }}>
                                <Text>Would you work with this worker again? Completed shift: {repeatPrompt.date}</Text>
                                <Text>Only response totals are shared.</Text>
                                <View style={{ flexDirection: 'row', gap: space.sm }}>
                                    {[true, false].map(answer => <Button key={String(answer)} mode={repeatAnswer === answer ? 'contained' : 'outlined'} accessibilityState={{ selected: repeatAnswer === answer }} disabled={ratingState.saving} onPress={() => setRepeatAnswer(answer)}>{answer ? 'Yes' : 'No'}</Button>)}
                                </View>
                            </View>
                        ) : repeatPrompt?.mode === 'complete' ? (
                            <Text>All eligible feedback is recorded.</Text>
                        ) : !repeatPrompt ? (
                            <Text>Review eligibility could not be loaded.</Text>
                        ) : (
                            <View style={{ gap: space.sm }}>
                                <Text>Select a star rating:</Text>
                                <View style={styles.starRow} accessibilityRole="radiogroup" accessibilityLabel="Star rating">
                                    {[1, 2, 3, 4, 5].map((val) => (
                                        <Pressable
                                            key={val}
                                            onPress={() => setRatingState((prev) => ({ ...prev, stars: val }))}
                                            accessibilityRole="radio"
                                            accessibilityState={{ checked: ratingState.stars === val }}
                                            accessibilityLabel={`${val} ${val === 1 ? 'star' : 'stars'}`}
                                            hitSlop={8}
                                            style={styles.starButton}
                                        >
                                            <Star
                                                size={30}
                                                color={val <= ratingState.stars ? colors.status.amber.solid : colors.textMuted}
                                                fill={val <= ratingState.stars ? colors.status.amber.solid : 'transparent'}
                                            />
                                        </Pressable>
                                    ))}
                                </View>
                                <TextInput
                                    mode="outlined"
                                    label="Comment (optional)"
                                    multiline
                                    value={ratingState.comment}
                                    onChangeText={(text) => setRatingState((prev) => ({ ...prev, comment: text }))}
                                />
                            </View>
                        )}
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={closeRatingDialog} style={styles.actionBtn}>Cancel</Button>
                        <Button
                            onPress={saveRating}
                            mode="contained"
                            disabled={(!repeatPrompt || repeatPrompt.mode === 'complete' || (repeatPrompt.mode === 'followup' ? ratingState.loading || ratingState.saving || Boolean(ratingState.error) || repeatAnswer === null : isRatingSaveDisabled({ loading: ratingState.loading, saving: ratingState.saving, stars: ratingState.stars, hasError: Boolean(ratingState.error) })))}
                            loading={ratingState.saving}
                            style={styles.actionBtn}
                        >
                            {ratingState.saving ? 'Saving...' : 'Save Rating'}
                        </Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>

            <Snackbar visible={!!snackbar} onDismiss={closeSnackbar} duration={3000}>
                {snackbar}
            </Snackbar>
        </>
    );
}

const styles = StyleSheet.create({
    pageHeader: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: 4, gap: 4 },
    pageTitle: { fontSize: 24, fontWeight: '900', color: colors.textPrimary },
    pageSubtitle: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl },
    starRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
    starButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    actionBtn: { minHeight: 44, justifyContent: 'center' },
});
