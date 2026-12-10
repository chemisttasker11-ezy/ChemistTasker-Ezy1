import { BRAND_COLORS } from '../../../constants/brandTheme';
import { visuallyHidden } from '@mui/utils';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Rating,
  Skeleton,
  Snackbar,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useAuth } from '../../../contexts/AuthContext';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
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
import OwnerAssignedShiftBoard from './OwnerAssignedShiftBoard';
import DashboardContentState from '../../../components/dashboard/DashboardContentState';
import { WorkerProfileDialog } from './ActiveShiftsPage/components/Dialogs/WorkerProfileDialog';
import PharmacyWorkerBlockControl from '../../../features/ratings/PharmacyWorkerBlockControl';
import { getSessionGeneration } from '../../../../landing_next/shared/browser-session';
import BookingOutcomes, { historySiteMatches } from '../shiftCenter/BookingOutcomes';

const gradientButtonSx = {
  borderRadius: 999,
  background: BRAND_COLORS.purple,
  color: '#fff',
  fontWeight: 800,
  textTransform: 'none',
  '&:hover': { background: '#40168F' },
};

type HistoryRead = { scope: string } & (
  { state: 'ready'; shifts: Shift[] } | { state: 'retry' | 'unavailable' }
);

function bookingPharmacyId(shift: Shift): number | null {
  const legacy = shift as Shift & { pharmacy_id?: unknown; pharmacyId?: unknown };
  const raw: unknown = shift.pharmacyDetail?.id ?? legacy.pharmacy_id ?? legacy.pharmacyId ?? shift.pharmacy;
  const value = typeof raw === 'object' && raw !== null && 'id' in raw ? raw.id : raw;
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export default function HistoryShiftsPage({ outcomesAdminPharmacyId }: { outcomesAdminPharmacyId?: number } = {}) {
  const { user, activePersona, activeAdminPharmacyId, hasCapability } = useAuth();
  const { selectedPharmacyId, workspace } = useWorkspace();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const scopedPharmacyId =
    activePersona === 'admin' && typeof activeAdminPharmacyId === 'number'
      ? activeAdminPharmacyId
      : null;
  const historyPharmacyId = outcomesAdminPharmacyId ?? scopedPharmacyId;
  const outcomesSite = outcomesAdminPharmacyId ?? (workspace === 'internal' ? selectedPharmacyId : null);
  const outcomesReady = outcomesSite != null && Number.isSafeInteger(outcomesSite) && outcomesSite > 0
    && (outcomesAdminPharmacyId === undefined ? activePersona !== 'admin' : scopedPharmacyId === outcomesSite)
    && historySiteMatches(search, outcomesSite) && hasCapability('MANAGE_ROSTER', outcomesSite);
  const session = getSessionGeneration();
  const scope = `${user?.id}:${activePersona}:${historyPharmacyId}:${session}`;
  const liveScope = useRef(scope);
  liveScope.current = scope;
  const mounted = useRef(true);
  const profileGeneration = useRef(0);

  const [historyRead, setHistoryRead] = useState<HistoryRead | null>(null);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const historyRegion = useRef<HTMLElement | null>(null);
  const readScope = `${scope}:${historyAttempt}`;
  const currentRead = historyRead?.scope === readScope ? historyRead : null;
  const [snackbar, setSnackbar] = useState<{ open: boolean; msg: string }>({ open: false, msg: '' });
  const [profile, setProfile] = useState<ShiftUser | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [profileContext, setProfileContext] = useState<{
    scope: string; pharmacyId: number | null; pharmacyName: string; workerId: number;
  } | null>(null);
  const visibleShifts = currentRead?.state === 'ready' ? currentRead.shifts : [];
  const showProfile = dialogOpen && profileContext?.scope === scope;

  const [rateModalOpen, setRateModalOpen] = useState(false);
  const [ratingScope, setRatingScope] = useState<string | null>(null);
  const [selectedWorkerId, setSelectedWorkerId] = useState<number | null>(null);
  const [currentStars, setCurrentStars] = useState<number>(0);
  const [currentComment, setCurrentComment] = useState<string>('');
  const [loadingExistingWorkerRating, setLoadingExistingWorkerRating] = useState(false);
  const [savingWorkerRating, setSavingWorkerRating] = useState(false);
  const [repeatPrompt, setRepeatPrompt] = useState<Awaited<ReturnType<typeof getRepeatWorkPrompt>> | null>(null);
  const [repeatAnswer, setRepeatAnswer] = useState<boolean | null>(null);
  const ratingGeneration = useRef(0);
  const savingRef = useRef(false);
  const scopeCurrent = () => mounted.current && liveScope.current === scope && session === getSessionGeneration();
  const postingBase = /^\/dashboard\/(?:owner|organization|admin\/[1-9]\d*)(?=\/|$)/.exec(pathname)?.[0];
  const canCopyShift = (shift: Shift) => {
    const pharmacyId = bookingPharmacyId(shift);
    return Boolean(postingBase && pharmacyId && Number.isSafeInteger(shift.id) && shift.id > 0
      && hasCapability('MANAGE_ROSTER', pharmacyId) && (activePersona !== 'admin' || scopedPharmacyId === pharmacyId)
      && shift.canCopyForNewPost === true);
  };
  const copyShift = (shift: Shift) => {
    const pharmacyId = bookingPharmacyId(shift);
    if (!postingBase || !pharmacyId || !scopeCurrent() || !canCopyShift(shift)) return;
    navigate({ pathname: `${postingBase}/post-shift`, search: new URLSearchParams({
      copy_from: String(shift.id), copy_pharmacy_id: String(pharmacyId),
    }).toString() });
  };
  const closeRateWorker = () => { ratingGeneration.current++; setRateModalOpen(false); setRatingScope(null); setRepeatPrompt(null); };
  useEffect(() => { closeRateWorker(); savingRef.current = false; setSavingWorkerRating(false);
    return () => { ratingGeneration.current++; }; }, [scope]);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    const current = () => active && liveScope.current === scope && session === getSessionGeneration();
    fetchHistoryShifts()
      .then((data) => {
        if (!current()) return;
        const filtered =
          historyPharmacyId != null
            ? data.filter((shift: Shift) => bookingPharmacyId(shift) === historyPharmacyId)
            : data;
        setHistoryRead({ scope: readScope, state: 'ready', shifts: filtered });
      })
      .catch((error: { status?: number; response?: { status?: number } } | null) => {
        if (!current()) return;
        const status = error?.status ?? error?.response?.status;
        setHistoryRead({ scope: readScope, state: status === 403 || status === 404 ? 'unavailable' : 'retry' });
      });
    return () => { active = false; mounted.current = false; profileGeneration.current++; };
  }, [historyPharmacyId, scope, session, readScope]);

  const closeSnackbar = () => setSnackbar((s) => ({ ...s, open: false }));
  const closeDialog = () => {
    profileGeneration.current++;
    setDialogOpen(false);
    setProfile(null);
    setProfileContext(null);
  };

  const openProfile = (shiftId: number, slotId: number | null, userId: number) => {
    if (!mounted.current || liveScope.current !== scope || session !== getSessionGeneration()) return;
    const shift = visibleShifts.find(row => row.id === shiftId);
    if (!shift) return;
    const pharmacyId = bookingPharmacyId(shift);
    const generation = ++profileGeneration.current;
    const current = () => mounted.current && generation === profileGeneration.current
      && liveScope.current === scope && session === getSessionGeneration();
    setProfile(null);
    setProfileContext(null);
    return viewAssignedShiftProfileService({
      type: 'history',
      shiftId,
      slotId: slotId ?? undefined,
      userId,
    })
      .then((result) => {
        if (!current()) return;
        if (result.id !== userId) throw new Error('The selected worker profile could not be confirmed.');
        setProfile(result);
        setProfileContext({ scope, workerId: userId,
          pharmacyId,
          pharmacyName: shift.pharmacyDetail?.name || '' });
        setDialogOpen(true);
      })
      .catch(() => { if (current()) setSnackbar({ open: true, msg: 'Failed to load profile' }); });
  };

  const openRateWorker = async (workerUserId: number) => {
    if (!scopeCurrent()) return;
    const generation = ++ratingGeneration.current;
    const current = () => scopeCurrent() && generation === ratingGeneration.current;
    setRatingScope(scope);
    setRepeatPrompt(null);
    setRepeatAnswer(null);
    setSelectedWorkerId(workerUserId);
    setRateModalOpen(true);
    setLoadingExistingWorkerRating(true);
    try {
      const prompt = await getRepeatWorkPrompt({ target_type: 'worker', target_id: workerUserId });
      if (!current()) return;
      const existing = prompt.mode === 'initial' ? await fetchMyRatingForTargetService({ targetType: 'worker', targetId: workerUserId }) : null;
      if (!current()) return;
      setRepeatPrompt(prompt);
      if (existing) {
        setCurrentStars(existing.stars || 0);
        setCurrentComment(existing.comment || '');
      } else {
        setCurrentStars(0);
        setCurrentComment('');
      }
    } catch {
      if (!current()) return;
      setSnackbar({ open: true, msg: 'Could not load review eligibility. Close and try again.' });
      setCurrentStars(0);
      setCurrentComment('');
    } finally {
      if (current()) setLoadingExistingWorkerRating(false);
    }
  };

  return (
    <Container maxWidth={false} disableGutters>
      <Typography component="h2" sx={visuallyHidden}>Shift History</Typography>

      <Box component="section" aria-label="Past shifts" tabIndex={-1} ref={historyRegion}>
        {currentRead?.state === 'retry' ? (
          <DashboardContentState kind="error" stableActionFocus
            title="Couldn’t load your past shifts"
            description="Try loading your completed shifts again."
            actionLabel="Retry past shifts"
            onAction={() => {
              if (!scopeCurrent()) return;
              historyRegion.current?.focus();
              setHistoryAttempt((attempt) => attempt + 1);
            }}
          />
        ) : currentRead?.state === 'unavailable' ? (
          <DashboardContentState kind="error" stableActionFocus
            title="Your past shifts are unavailable"
            description="Check your current workspace on the dashboard."
            actionLabel={postingBase ? 'Open workspace overview' : undefined}
            onAction={postingBase ? () => navigate({ pathname: `${postingBase}/overview`, search }) : undefined}
          />
        ) : (
          <OwnerAssignedShiftBoard
            title="Shift History"
            shifts={visibleShifts}
            loading={currentRead === null}
            emptyText="Finished shifts show here, so you can check them and rate the team."
            mode="history"
            canCopyShift={canCopyShift}
            onCopyShift={copyShift}
            onViewAssigned={openProfile}
            onRateAssigned={openRateWorker}
          />
        )}
      </Box>
      <BookingOutcomes accountId={user?.id} scope={outcomesReady && outcomesSite != null ? { side: 'pharmacy', pharmacyId: outcomesSite } : null}
        unavailable={outcomesSite == null ? 'Choose a pharmacy to see its booking outcomes.' : 'Booking outcomes are unavailable in this pharmacy workspace.'} />

      <Snackbar
        open={snackbar.open}
        autoHideDuration={4000}
        onClose={closeSnackbar}
        message={snackbar.msg}
        action={
          <IconButton size="small" onClick={closeSnackbar} color="inherit">
            <CloseIcon fontSize="small" />
          </IconButton>
        }
      />

      <Dialog open={rateModalOpen && ratingScope === scope} onClose={() => !savingWorkerRating && closeRateWorker()} fullWidth maxWidth="sm">
        <DialogTitle>Review Assigned Team Member</DialogTitle>
        <DialogContent>
          {loadingExistingWorkerRating ? (
            <Box display="flex" justifyContent="center" py={3}>
              <Skeleton variant="rectangular" width="100%" height={100} />
            </Box>
          ) : repeatPrompt?.mode === 'followup' ? (
            <Box display="flex" flexDirection="column" gap={2}>
              <Typography>Would you work with this worker again? Completed shift: {repeatPrompt.date}</Typography>
              <Typography variant="body2">Only response totals are shared, not your individual answer.</Typography>
              <Box display="flex" gap={1}>{[true, false].map(answer => <Button key={String(answer)} aria-pressed={repeatAnswer === answer} variant={repeatAnswer === answer ? 'contained' : 'outlined'} onClick={() => setRepeatAnswer(answer)} disabled={savingWorkerRating}>{answer ? 'Yes' : 'No'}</Button>)}</Box>
            </Box>
          ) : repeatPrompt?.mode === 'complete' ? (
            <Typography>All eligible feedback is recorded.</Typography>
          ) : !repeatPrompt ? (
            <Typography role="alert">Review eligibility could not be loaded.</Typography>
          ) : (
            <Box display="flex" flexDirection="column" gap={2} mt={1}>
              <Typography>Select a star rating:</Typography>
              <Rating
                name="assigned-team-member-rating"
                value={currentStars}
                size="large"
                onChange={(_, value) => setCurrentStars(value || 0)}
              />
              <TextField
                label="Comment (optional)"
                multiline
                minRows={3}
                value={currentComment}
                onChange={(e) => setCurrentComment(e.target.value)}
                fullWidth
              />
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={closeRateWorker} disabled={savingWorkerRating}>Cancel</Button>
          <Button
            onClick={async () => {
              if (!scopeCurrent() || ratingScope !== scope) return;
              if (!selectedWorkerId || !repeatPrompt || repeatPrompt.mode === 'complete' || savingRef.current) return;
              if (repeatPrompt.mode === 'followup' ? repeatAnswer === null : currentStars === 0) return;
              const generation = ratingGeneration.current;
              savingRef.current = true;
              setSavingWorkerRating(true);
              try {
                if (repeatPrompt.mode === 'followup') {
                  await submitRepeatWorkResponse({ target_type: 'worker', target_id: selectedWorkerId, assignment_id: repeatPrompt.assignment_id, would_work_again: repeatAnswer! });
                } else await createRatingService({
                  direction: 'OWNER_TO_WORKER',
                  ratee_user: selectedWorkerId,
                  stars: currentStars,
                  comment: currentComment,
                });
                if (!scopeCurrent() || generation !== ratingGeneration.current) return;
                setSnackbar({ open: true, msg: 'Feedback saved successfully!' });
                closeRateWorker();
              } catch {
                if (scopeCurrent() && generation === ratingGeneration.current) setSnackbar({ open: true, msg: 'Failed to save feedback. Try again.' });
              } finally {
                if (scopeCurrent()) { savingRef.current = false; setSavingWorkerRating(false); }
              }
            }}
            variant="contained"
            disabled={savingWorkerRating || loadingExistingWorkerRating || !repeatPrompt || repeatPrompt.mode === 'complete' || (repeatPrompt.mode === 'followup' ? repeatAnswer === null : currentStars === 0)}
            sx={gradientButtonSx}
          >
            {savingWorkerRating ? 'Saving...' : 'Save Rating'}
          </Button>
        </DialogActions>
      </Dialog>

      <WorkerProfileDialog open={showProfile} loading={false} profile={profile} onClose={closeDialog}
        privateControls={showProfile && profileContext?.pharmacyId ? <PharmacyWorkerBlockControl
          pharmacyId={profileContext.pharmacyId} workerId={profileContext.workerId}
          pharmacyName={profileContext.pharmacyName} /> : null} />
    </Container>
  );
}
