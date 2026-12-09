import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Box, Button, Paper, Stack, Typography } from '@mui/material';
import { ApiError, finance, type FinanceDraft, type FinanceInternalSource } from '@chemisttasker/shared-core';
import { getSessionGeneration, watchSession } from '../../../landing_next/shared/browser-session';
import DashboardContentState from '../../components/dashboard/DashboardContentState';
import PageHeader from '../../components/ui/PageHeader';
import { formatDay } from '../dashboard/sidebar/Invoices/invoiceParts';

type LinkedState =
  | { kind: 'checking' | 'unavailable' | 'denied' | 'retry' }
  | { kind: 'pick'; sources: FinanceInternalSource[] }
  | { kind: 'ready'; draft: FinanceDraft };

type Props = {
  shiftId: number;
  onClose: () => void;
  closeLabel: string;
  children: (draft: FinanceDraft) => ReactNode;
};

const isId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const validSource = (row: FinanceInternalSource) => isId(row.assignment_id) && isId(row.slot_id)
  && typeof row.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.date)
  && typeof row.start_time === 'string' && /^\d{2}:\d{2}(:\d{2})?$/.test(row.start_time)
  && typeof row.end_time === 'string' && /^\d{2}:\d{2}(:\d{2})?$/.test(row.end_time);
const matchingDraft = (draft: FinanceDraft, source: FinanceInternalSource) =>
  Boolean(draft?.customer && draft.request_key && draft.source_assignment_ids?.length === 1
    && draft.source_assignment_ids[0] === source.assignment_id && Array.isArray(draft.lines) && draft.lines.length
    && draft.lines.every(line => line?.source_assignment_id === source.assignment_id
      && (line.shift_id == null || line.shift_id === source.shift_id)));

/** Verify an invoice source from History before mounting an editable draft. No invoice is persisted here. */
export default function LinkedBookingDraftGate({ shiftId, onClose, closeLabel, children }: Props) {
  const [state, setState] = useState<LinkedState>({ kind: 'checking' });
  const [attempt, setAttempt] = useState(0);
  const [sessionChanged, setSessionChanged] = useState(false);
  const session = useRef(getSessionGeneration());
  const requestedAssignment = useRef<number | null>(null);
  const transitioning = useRef(false);
  const region = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onSession = () => { if (getSessionGeneration() !== session.current) setSessionChanged(true); };
    const unsubscribe = watchSession(onSession);
    onSession();
    return unsubscribe;
  }, []);

  useEffect(() => {
    let active = true;
    const isCurrent = () => active && session.current === getSessionGeneration();
    const report = (next: LinkedState) => {
      if (!isCurrent()) return;
      transitioning.current = false;
      setState(next);
    };
    const load = async () => {
      if (!isCurrent()) return;
      if (!isId(shiftId)) { report({ kind: 'unavailable' }); return; }
      let readingPrefill = false;
      try {
        const all = await finance.internalSources();
        if (!isCurrent()) return;
        if (!Array.isArray(all)) { report({ kind: 'retry' }); return; }
        const matches = all.filter(row => row?.shift_id === shiftId);
        if (!matches.every(validSource) || new Set(matches.map(row => row.assignment_id)).size !== matches.length) {
          report({ kind: 'retry' });
          return;
        }
        const requested = requestedAssignment.current;
        if (requested === null && matches.length > 1) { report({ kind: 'pick', sources: matches }); return; }
        const source = requested === null ? matches[0] : matches.find(row => row.assignment_id === requested);
        if (!source) { report({ kind: 'unavailable' }); return; }
        // The retry is a read of the same selected booking, never a new selection
        // or invoice mutation. The backend rechecks eligibility for this exact id.
        requestedAssignment.current = source.assignment_id;
        readingPrefill = true;
        const draft = await finance.internalPrefill([source.assignment_id]);
        report(matchingDraft(draft, source) ? { kind: 'ready', draft } : { kind: 'retry' });
      } catch (failure) {
        const status = failure instanceof ApiError ? failure.status : undefined;
        if (status === 401 || status === 403) report({ kind: 'denied' });
        else if (readingPrefill && status != null && [400, 404, 409, 410, 422].includes(status)) report({ kind: 'unavailable' });
        else report({ kind: 'retry' });
      }
    };
    void load();
    return () => { active = false; };
  }, [shiftId, attempt]);

  const loadAgain = (assignmentId?: number) => {
    if (transitioning.current || getSessionGeneration() !== session.current) return;
    transitioning.current = true;
    if (assignmentId !== undefined) requestedAssignment.current = assignmentId;
    region.current?.focus({ preventScroll: true });
    setState({ kind: 'checking' });
    setAttempt(value => value + 1);
  };

  if (state.kind === 'ready' && !sessionChanged && session.current === getSessionGeneration()) return children(state.draft);

  return <Box ref={region} component="section" aria-label="Booked shift invoice" tabIndex={-1}>
    <PageHeader title="New invoice" subtitle="Check the booking before starting an invoice."
      actions={!sessionChanged && state.kind === 'checking'
        ? <Button sx={{ minHeight: 44 }} variant="outlined" onClick={onClose}>{closeLabel}</Button> : undefined} />
    {sessionChanged || session.current !== getSessionGeneration()
      ? <DashboardContentState kind="error" cardTitleLevel="h2" title="Your sign-in changed"
          description="Return to Invoices to continue with your current account." actionLabel={closeLabel} onAction={onClose} stableActionFocus />
      : state.kind === 'checking'
        ? <DashboardContentState kind="loading" title="Checking this shift…" />
        : state.kind === 'pick'
          ? <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 'var(--ct-card-radius)' }}>
              <Stack gap={1.5}>
                <Typography component="h2" variant="h6">Choose the shift date</Typography>
                <Typography color="text.secondary">Choose the accepted date and time you want to invoice.</Typography>
                <Stack alignItems="flex-start" gap={1}>
                  {state.sources.map(source => <Button key={source.assignment_id} variant="outlined"
                    sx={{ minHeight: 44, maxWidth: '100%', whiteSpace: 'normal', overflowWrap: 'anywhere', textAlign: 'left' }}
                    onClick={() => loadAgain(source.assignment_id)}>
                    {formatDay(source.date)} · {source.start_time.slice(0, 5)}–{source.end_time.slice(0, 5)}
                  </Button>)}
                  <Button sx={{ minHeight: 44 }} onClick={onClose}>{closeLabel}</Button>
                </Stack>
              </Stack>
            </Paper>
          : state.kind === 'retry'
            ? <DashboardContentState kind="error" cardTitleLevel="h2" title="Couldn’t check this shift"
                description="Check the booking again before starting an invoice. Nothing has been saved."
                actionLabel="Try again" onAction={() => loadAgain()} secondaryAction={{ label: closeLabel, onAction: onClose }} stableActionFocus />
            : <DashboardContentState kind="error" cardTitleLevel="h2"
                title={state.kind === 'denied' ? 'You can’t access this shift' : 'This shift isn’t available to invoice'}
                description={state.kind === 'denied' ? 'If you think this is a mistake, contact the pharmacy’s owner or admin. Return to Invoices to check records available to your account.'
                  : 'This booking can’t start an invoice. Return to Invoices to check your records.'}
                actionLabel={closeLabel} onAction={onClose} stableActionFocus />}
  </Box>;
}
