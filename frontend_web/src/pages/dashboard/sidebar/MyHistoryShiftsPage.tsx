// The worker's Shift Centre: History. Shifts the worker has done, with an invoice and a pharmacy rating for each.
import { useEffect, useRef, useState } from "react";
import { Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Rating, Skeleton, Snackbar, Stack, TextField, Typography } from "@mui/material";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../../contexts/AuthContext";
import { useWorkspace } from "../../../contexts/WorkspaceContext";
import {
  createRatingService,
  getRepeatWorkPrompt,
  submitRepeatWorkResponse,
  fetchMyHistoryShifts,
  fetchMyRatingForTargetService,
  fetchRatingsSummaryService,
  type Shift,
  type ShiftRatingSummary,
} from "@chemisttasker/shared-core";
import PageHeader from "../../../components/ui/PageHeader";
import { STAFF_SECTION_COPY, StaffShiftCentreTabs } from "../shiftCenter/StaffShiftCentreTabs";
import { ACTION_ICONS, PharmacyDetailsDialog, WorkerBookedShiftBoard } from "../shiftCenter/WorkerBookedShifts";
import { RowAction } from "../shiftCenter/ShiftCentreParts";
import BookingOutcomes from "../shiftCenter/BookingOutcomes";
import { getSessionGeneration } from "../../../../landing_next/shared/browser-session";

const STAR_WORDS = ["", "Poor", "Below expectations", "Good", "Very good", "Excellent"];

export default function MyHistoryShiftsPage() {
  const navigate = useNavigate();
  const { user, activePersona } = useAuth();
  const { workspace, selectedPharmacyId } = useWorkspace();
  const { pathname, search } = useLocation();
  const query = new URLSearchParams(search);
  const workspaces = query.getAll('workspace');
  const base = user?.role === "OTHER_STAFF" ? "/dashboard/otherstaff" : "/dashboard/pharmacist";
  const myPlatformHistory = activePersona !== 'admin' && (user?.role === 'PHARMACIST' || user?.role === 'OTHER_STAFF')
    && pathname.replace(/\/$/, '') === `${base}/shifts/history`
    && workspace === 'platform' && selectedPharmacyId == null
    && !['pharmacy_id', 'pharmacy', 'pharmacyId'].some(key => query.has(key));
  const canViewMyOutcomes = myPlatformHistory && workspaces.length === 1 && workspaces[0] === 'platform';
  const canOpenMyOutcomes = myPlatformHistory && workspaces.length === 0;
  const historySession = getSessionGeneration();
  const historyScope = JSON.stringify([user?.id, activePersona, workspace, selectedPharmacyId, pathname, search, historySession]);
  const currentHistoryScope = useRef(historyScope);
  currentHistoryScope.current = historyScope;
  const openMyOutcomes = () => {
    if (!canOpenMyOutcomes || currentHistoryScope.current !== historyScope || getSessionGeneration() !== historySession) return;
    const newQuery = new URLSearchParams(search);
    newQuery.set('workspace', 'platform');
    navigate(`${base}/shifts/history?${newQuery}`);
  };
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [ratings, setRatings] = useState<Record<number, ShiftRatingSummary>>({});
  const [pharmacy, setPharmacy] = useState<Shift["pharmacyDetail"] | null>(null);
  const [rateTarget, setRateTarget] = useState<{ id: number; name: string } | null>(null);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [repeatPrompt, setRepeatPrompt] = useState<Awaited<ReturnType<typeof getRepeatWorkPrompt>> | null>(null);
  const [repeatAnswer, setRepeatAnswer] = useState<boolean | null>(null);
  const ratingGeneration = useRef(0);
  const savingRef = useRef(false);
  const closeRating = () => { ratingGeneration.current++; setRateTarget(null); setRepeatPrompt(null); };
  useEffect(() => { closeRating(); return () => { ratingGeneration.current++; }; }, [user?.id]);

  const loadRating = (id: number) =>
    fetchRatingsSummaryService({ targetType: "pharmacy", targetId: id })
      .then(summary => setRatings(prev => ({ ...prev, [id]: summary })))
      .catch(() => undefined);

  useEffect(() => {
    fetchMyHistoryShifts()
      .then(data => {
        setShifts(data);
        new Set(data.map((shift: Shift) => shift.pharmacyDetail?.id).filter((id): id is number => typeof id === "number"))
          .forEach(id => void loadRating(id));
      })
      .catch(() => setMessage("We could not load your past shifts. Try again in a moment."))
      .finally(() => setLoading(false));
  }, []);

  const openRating = async (id: number, name: string) => {
    const generation = ++ratingGeneration.current;
    setRepeatPrompt(null);
    setRepeatAnswer(null);
    setRateTarget({ id, name });
    setLoadingExisting(true);
    try {
      const prompt = await getRepeatWorkPrompt({ target_type: 'pharmacy', target_id: id });
      const existing = prompt.mode === 'initial' ? await fetchMyRatingForTargetService({ targetType: "pharmacy", targetId: id }) : null;
      if (generation !== ratingGeneration.current) return;
      setRepeatPrompt(prompt);
      setStars(existing?.stars || 0);
      setComment(existing?.comment || "");
    } catch {
      if (generation !== ratingGeneration.current) return;
      setMessage("Could not load review eligibility. Close and try again.");
      setStars(0);
      setComment("");
    } finally {
      if (generation === ratingGeneration.current) setLoadingExisting(false);
    }
  };

  const saveRating = async () => {
    if (!rateTarget || !repeatPrompt || repeatPrompt.mode === 'complete' || savingRef.current) return;
    if (repeatPrompt.mode === 'followup' ? repeatAnswer === null : stars === 0) return;
    const generation = ratingGeneration.current;
    savingRef.current = true;
    setSaving(true);
    try {
      if (repeatPrompt.mode === 'followup') await submitRepeatWorkResponse({ target_type: 'pharmacy', target_id: rateTarget.id, assignment_id: repeatPrompt.assignment_id, would_work_again: repeatAnswer! });
      else await createRatingService({ direction: "WORKER_TO_PHARMACY", ratee_pharmacy: rateTarget.id, stars, comment });
      if (generation !== ratingGeneration.current) return;
      await loadRating(rateTarget.id);
      if (generation !== ratingGeneration.current) return;
      setMessage("Thanks. Your feedback is saved.");
      closeRating();
    } catch {
      if (generation === ratingGeneration.current) setMessage("Your feedback could not be saved. Try again.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Box>
      <PageHeader title="Shift Centre" subtitle={STAFF_SECTION_COPY.history}>
        <StaffShiftCentreTabs value="history" />
      </PageHeader>
      <WorkerBookedShiftBoard mode="history" shifts={shifts} loading={loading} ratings={ratings}
        actions={shift => {
          const p = shift.pharmacyDetail;
          return (
            <>
              <RowAction kind="primary" startIcon={ACTION_ICONS.invoice}
                onClick={() => navigate(`${base}/invoice/new?shiftId=${shift.id}&pharmacyId=${p?.id ?? ""}`)}>
                Create invoice
              </RowAction>
              <RowAction startIcon={ACTION_ICONS.rate} disabled={!p?.id} onClick={() => p?.id && void openRating(p.id, p.name ?? "Pharmacy")}>
                Rate pharmacy
              </RowAction>
              <RowAction startIcon={ACTION_ICONS.details} disabled={!p} onClick={() => setPharmacy(p)}>Details</RowAction>
            </>
          );
        }} />
      <BookingOutcomes accountId={user?.id} scope={canViewMyOutcomes ? { side: 'worker' } : null}
        unavailable={canOpenMyOutcomes ? 'See cancelled bookings, expired offers and no-show reports across pharmacies.'
          : 'Booking outcomes across pharmacies aren’t shown in this History view.'}
        unavailableAction={canOpenMyOutcomes && <Button variant="outlined" sx={{ alignSelf: 'flex-start', minHeight: 44 }}
          onClick={openMyOutcomes}>Show my booking outcomes</Button>} />

      <PharmacyDetailsDialog pharmacy={pharmacy ?? null} onClose={() => setPharmacy(null)} />

      <Dialog open={Boolean(rateTarget)} onClose={() => !saving && closeRating()} fullWidth maxWidth="xs" aria-labelledby="rate-pharmacy-title">
        <DialogTitle id="rate-pharmacy-title" sx={{ fontFamily: "var(--ct-font-display)", fontWeight: 500 }}>Rate {rateTarget?.name}</DialogTitle>
        <DialogContent>
          {loadingExisting ? <Skeleton variant="rounded" height={120} /> : repeatPrompt?.mode === 'followup' ? (
            <Stack spacing={2}>
              <Typography>Would you work at this pharmacy again? Completed shift: {repeatPrompt.date}</Typography>
              <Typography variant="body2">Only response totals are shared.</Typography>
              <Stack direction="row" spacing={1}>{[true, false].map(answer => <Button key={String(answer)} aria-pressed={repeatAnswer === answer} variant={repeatAnswer === answer ? 'contained' : 'outlined'} disabled={saving} onClick={() => setRepeatAnswer(answer)}>{answer ? 'Yes' : 'No'}</Button>)}</Stack>
            </Stack>
          ) : repeatPrompt?.mode === 'complete' ? <Typography>All eligible feedback is recorded.</Typography> : !repeatPrompt ? <Typography role="alert">Review eligibility could not be loaded.</Typography> : (
            <Stack spacing={2} sx={{ pt: 0.5 }}>
              <Typography sx={{ fontSize: 13.5, color: "var(--ct-text-secondary)" }}>
                Your rating helps other workers choose where to work.
              </Typography>
              <Stack direction="row" spacing={1.5} alignItems="center">
                <Rating name="pharmacy-rating" value={stars} size="large" onChange={(_, value) => setStars(value || 0)} />
                <Typography sx={{ fontSize: 14, fontWeight: 600, color: "var(--ct-text-primary)" }} aria-live="polite">{STAR_WORDS[stars]}</Typography>
              </Stack>
              <TextField label="Comment (optional)" multiline minRows={3} value={comment} onChange={event => setComment(event.target.value)} fullWidth />
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={closeRating} disabled={saving}>Cancel</Button>
          <Button variant="contained" onClick={saveRating} disabled={saving || loadingExisting || !repeatPrompt || repeatPrompt.mode === 'complete' || (repeatPrompt.mode === 'followup' ? repeatAnswer === null : stars === 0)}
            startIcon={saving ? <CircularProgress size={16} color="inherit" /> : undefined}>
            {saving ? "Saving…" : "Save rating"}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={Boolean(message)} autoHideDuration={4000} onClose={() => setMessage("")} message={message} />
    </Box>
  );
}
