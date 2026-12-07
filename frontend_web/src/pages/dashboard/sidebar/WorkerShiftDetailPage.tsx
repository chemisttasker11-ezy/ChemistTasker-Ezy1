import React, { useEffect, useState, useCallback, useLayoutEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Container, Typography, Snackbar, Alert } from '@mui/material';
import DashboardContentState from '../../../components/dashboard/DashboardContentState';
import { useAuth } from '../../../contexts/AuthContext';
import {
  Shift,
  ApiError,
  getApiConfig,
  expressInterestInShiftService,
  fetchShiftInterests,
  fetchShiftRejections,
  fetchWorkerShiftDetailService,
  rejectShiftService,
  type ShiftCounterOfferPayload,
} from '@chemisttasker/shared-core';
import ShiftsBoard from './ShiftsBoard';
import { submitCounterOfferDirect } from './ShiftsBoard/utils/submitCounterOffer';

const getErrorMessage = (error: unknown, fallback: string) => {
  const detail = (error as any)?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
};

const isSlotIdRequiredError = (error: unknown) => {
  const detail = (error as any)?.response?.data?.detail;
  const message = error instanceof Error ? error.message : null;
  return [detail, message].some((value) => typeof value === 'string' && value.includes('slot_id is required'));
};

const rejectSlotIdsWithBatchFallback = async (shiftId: number, slotIds: number[], isCurrent: () => boolean) => {
  try {
    await rejectShiftService({ shiftId, slotIds } as any);
  } catch (err) {
    if (!isCurrent() || !isSlotIdRequiredError(err)) throw err;
    await Promise.all(slotIds.map((slotId) => rejectShiftService({ shiftId, slotId })));
  }
};

// Key the entire board, including its local selection and application markers, to the current authority.
const WorkerShiftDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const auth = useAuth();
  const config = getApiConfig();
  const scopeKey = JSON.stringify([id, auth?.user?.id, auth?.user?.role, auth?.activePersona,
    auth?.activeAdminAssignmentId, config.baseURL, config.getSessionGeneration?.()]);
  return <ScopedWorkerShiftDetail key={scopeKey} id={id} userId={auth?.user?.id} />;
};

const ScopedWorkerShiftDetail: React.FC<{ id?: string; userId?: number }> = ({ id, userId }) => {
  const navigate = useNavigate();
  const config = getApiConfig();
  const session = config.getSessionGeneration?.();
  const baseURL = config.baseURL;
  const scope = useRef({ active: false, generation: 0, loading: true, responding: false });
  const isCurrent = useCallback(() => scope.current.active
    && getApiConfig().getSessionGeneration?.() === session && getApiConfig().baseURL === baseURL, [session, baseURL]);

  const [shift, setShift] = useState<Shift | null>(null);
  const [loading, setLoading] = useState(true);
  const [responding, setResponding] = useState(false);
  const [readState, setReadState] = useState<'unavailable' | 'retryable' | null>(null);
  const recoveryFocus = useRef(false);
  const boardRoot = useRef<HTMLDivElement>(null);

  const [appliedShiftIds, setAppliedShiftIds] = useState<number[]>([]);
  const [appliedSlotIds, setAppliedSlotIds] = useState<number[]>([]);
  const [rejectedShiftIds, setRejectedShiftIds] = useState<number[]>([]);
  const [rejectedSlotIds, setRejectedSlotIds] = useState<number[]>([]);
  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string | null; severity?: 'success' | 'error' }>({
    open: false,
    message: null,
    severity: 'success',
  });

  useLayoutEffect(() => {
    const state = scope.current;
    state.active = true;
    return () => { state.active = false; state.generation++; };
  }, []);

  const loadShift = useCallback(async (recovery = false) => {
    const state = scope.current;
    if (!isCurrent() || state.responding || (recovery && state.loading)) return;
    const ticket = ++state.generation;
    const current = () => isCurrent() && state.generation === ticket;
    const shiftId = Number(id);
    if (userId == null || !id || !Number.isSafeInteger(shiftId) || shiftId <= 0) {
      state.loading = false;
      setShift(null);
      setReadState('unavailable');
      setLoading(false);
      return;
    }
    state.loading = true;
    setLoading(true);
    if (!recovery) setReadState(null);
    let unavailableDetail: ApiError | undefined;
    try {
      const [detail, interests, rejections] = await Promise.all([
        fetchWorkerShiftDetailService(shiftId).catch(err => {
          if (err instanceof ApiError && [403, 404, 410].includes(err.status)) unavailableDetail = err;
          throw err;
        }),
        fetchShiftInterests({ userId }),
        fetchShiftRejections({ userId }),
      ]);
      if (!current()) return;
      setShift(detail);
      setReadState(null);
      if (recovery) recoveryFocus.current = true;
      setAppliedSlotIds(
        interests.map((i: any) => i.slotId).filter((slotId: unknown): slotId is number => typeof slotId === 'number')
      );
      setAppliedShiftIds(
        interests.filter((i: any) => i.slotId == null).map((i: any) => i.shift)
      );
      setRejectedSlotIds(
        rejections.map((r: any) => r.slotId).filter((slotId: unknown): slotId is number => typeof slotId === 'number')
      );
      setRejectedShiftIds(
        rejections.filter((r: any) => r.slotId == null).map((r: any) => r.shift)
      );
    } catch (err) {
      if (current()) {
        setShift(null);
        setReadState(unavailableDetail && err === unavailableDetail ? 'unavailable' : 'retryable');
      }
    } finally {
      if (current()) {
        state.loading = false;
        setLoading(false);
      }
    }
  }, [id, userId, isCurrent]);

  useEffect(() => { void loadShift(); }, [loadShift]);
  useEffect(() => {
    if (!loading && !readState && recoveryFocus.current) {
      recoveryFocus.current = false;
      boardRoot.current?.focus();
    }
  }, [loading, readState]);

  // A synchronous lock prevents two clicks before React renders the disabled controls.
  const runResponse = async (targetShiftId: number, action: () => Promise<void>, fallback: string) => {
    const state = scope.current;
    if (!isCurrent() || state.loading || state.responding || targetShiftId !== Number(id) || shift?.id !== targetShiftId) {
      throw new Error('This shift action is no longer available.');
    }
    state.responding = true;
    setResponding(true);
    try {
      await action();
      if (!isCurrent()) throw new Error('Shift context changed.');
    } catch (err) {
      if (isCurrent()) setSnackbar({ open: true, message: getErrorMessage(err, fallback), severity: 'error' });
      throw err;
    } finally {
      state.responding = false;
      if (isCurrent()) setResponding(false);
    }
  };

  const handleApplyAll = (targetShift: Shift) => runResponse(targetShift.id, async () => {
    const shiftSlots = targetShift.slots ?? [];
    if (targetShift.singleUserOnly || shiftSlots.length === 0) {
      await expressInterestInShiftService({ shiftId: targetShift.id, slotId: null });
      if (isCurrent()) setAppliedShiftIds((prev) => Array.from(new Set([...prev, targetShift.id])));
      return;
    }
    await expressInterestInShiftService({ shiftId: targetShift.id, slotIds: shiftSlots.map((slot) => slot.id) });
    if (isCurrent()) setAppliedSlotIds((prev) => Array.from(new Set([...prev, ...shiftSlots.map((s) => s.id)])));
  }, 'Failed to express interest.');

  const handleApplySlot = (targetShift: Shift, slotId: number) => runResponse(targetShift.id, async () => {
    await expressInterestInShiftService({ shiftId: targetShift.id, slotId });
    if (isCurrent()) setAppliedSlotIds((prev) => Array.from(new Set([...prev, slotId])));
  }, 'Failed to express interest.');

  const handleApplySlots = (targetShift: Shift, slotIds: number[]) => runResponse(targetShift.id, async () => {
    const uniqueSlotIds = Array.from(new Set(slotIds));
    if (uniqueSlotIds.length === 0 || uniqueSlotIds.some(slotId => !Number.isSafeInteger(slotId) || slotId <= 0)) {
      throw new Error('Select valid shift dates before applying.');
    }
    await expressInterestInShiftService({ shiftId: targetShift.id, slotIds: uniqueSlotIds });
    if (isCurrent()) setAppliedSlotIds((prev) => Array.from(new Set([...prev, ...uniqueSlotIds])));
  }, 'Failed to express interest in selected slots.');

  const handleRejectShift = (targetShift: Shift) => runResponse(targetShift.id, async () => {
    await rejectShiftService({ shiftId: targetShift.id, slotId: null });
    if (isCurrent()) setRejectedShiftIds((prev) => Array.from(new Set([...prev, targetShift.id])));
  }, 'Failed to reject shift.');

  const handleRejectSlot = (targetShift: Shift, slotId: number) => runResponse(targetShift.id, async () => {
    await rejectShiftService({ shiftId: targetShift.id, slotId });
    if (isCurrent()) setRejectedSlotIds((prev) => Array.from(new Set([...prev, slotId])));
  }, 'Failed to reject slot.');

  const handleRejectSlots = (targetShift: Shift, slotIds: number[]) => runResponse(targetShift.id, async () => {
    await rejectSlotIdsWithBatchFallback(targetShift.id, slotIds, isCurrent);
    if (isCurrent()) setRejectedSlotIds((prev) => Array.from(new Set([...prev, ...slotIds])));
  }, 'Failed to reject selected slots.');

  const handleSubmitCounterOffer = (payload: ShiftCounterOfferPayload) => runResponse(payload.shiftId, async () => {
    await submitCounterOfferDirect(payload);
  }, 'Failed to submit counter offer.');

  if (readState) {
    const unavailable = readState === 'unavailable';
    const openPublic = () => navigate('../public?workspace=platform', { relative: 'path', replace: true });
    return (
      <Container sx={{ py: 3 }}>
        <Typography component="h1" variant="h5" sx={{ mb: 2 }}>Shift details</Typography>
        <DashboardContentState
          compact
          kind={unavailable ? 'empty' : 'error'}
          cardTitleLevel="h2"
          title={unavailable ? 'This shift is unavailable' : 'We couldn’t load this shift'}
          description={unavailable
            ? 'This shift isn’t available to open here. You can browse other public shifts.'
            : 'Try loading the same shift again, or browse other public shifts.'}
          actionLabel={unavailable ? 'Browse public shifts' : 'Reload shift'}
          onAction={unavailable ? openPublic : () => { void loadShift(true); }}
          secondaryAction={unavailable ? undefined : { label: 'Browse public shifts', onAction: openPublic }}
          stableActionFocus
        />
        {!unavailable && loading && (
          <Typography role="status" variant="body2" sx={{ mt: 1 }}>Checking this shift…</Typography>
        )}
      </Container>
    );
  }

  return (
    <Container ref={boardRoot} tabIndex={-1} aria-label="Shift details" sx={{ py: 3 }}>
      <ShiftsBoard
        title="Shift Details"
        shifts={shift ? [shift] : []}
        loading={loading}
        onApplyAll={handleApplyAll}
        onApplySlot={handleApplySlot}
        onApplySlots={handleApplySlots}
        onSubmitCounterOffer={handleSubmitCounterOffer}
        onRejectShift={handleRejectShift}
        onRejectSlot={handleRejectSlot}
        onRejectSlots={handleRejectSlots}
        initialAppliedShiftIds={appliedShiftIds}
        initialAppliedSlotIds={appliedSlotIds}
        initialRejectedShiftIds={rejectedShiftIds}
        initialRejectedSlotIds={rejectedSlotIds}
        actionDisabledGuard={() => loading || responding}
        disableLocalPersistence
        enableSaved={false}
        hideSaveToggle
        hideFiltersAndSort
        hideTabs
        onRefresh={() => loadShift()}
      />
      <Snackbar
        open={snackbar.open}
        autoHideDuration={4000}
        onClose={() => setSnackbar({ ...snackbar, open: false })}
      >
        <Alert severity={snackbar.severity ?? 'success'} onClose={() => setSnackbar({ ...snackbar, open: false })}>
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Container>
  );
};

export default WorkerShiftDetailPage;
