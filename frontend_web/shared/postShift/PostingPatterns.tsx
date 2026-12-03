import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import { captureNamedPostingPattern, shiftPostingPatterns, type PostingPatternSettings, type PostingPatternSummary, type ShiftPostingDraft } from '@chemisttasker/shared-core';

type Mode = { kind: 'list' } | { kind: 'save' } | { kind: 'rename' | 'delete'; row: PostingPatternSummary };
type Props = {
  pharmacyId: number; pharmacyName: string; canSave: boolean; blocked: boolean; isCurrent: () => boolean;
  hrefFor: (id: string) => string; getDraft: () => ShiftPostingDraft;
  automaticEscalation: PostingPatternSettings['automaticEscalation'];
};
const patternAction = {
  minHeight: 44,
  '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
};

export default function PostingPatterns(props: Props) {
  const { pharmacyId, pharmacyName, canSave, blocked, hrefFor } = props;
  const title = useId(), hint = useId();
  const [mode, setMode] = useState<Mode | null>(null), [rows, setRows] = useState<PostingPatternSummary[]>([]);
  const [name, setName] = useState(''), [busy, setBusy] = useState(false), [readFailed, setReadFailed] = useState(false);
  const [error, setError] = useState(''), [nameError, setNameError] = useState(''), [notice, setNotice] = useState('');
  const [writeUncertain, setWriteUncertain] = useState(false);
  const live = useRef(props); live.current = props;
  const epoch = useRef(0), inFlight = useRef<'read' | 'write' | null>(null), mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; epoch.current++; }; }, []);
  const allowed = () => !live.current.blocked && live.current.isCurrent();
  const close = (unresolved = true) => {
    if (unresolved && inFlight.current === 'write') setWriteUncertain(true);
    epoch.current++; setMode(null); setError(''); setNameError('');
  };

  async function run(action: (current: () => boolean) => Promise<void>, isList = false) {
    if (inFlight.current || !allowed()) return;
    inFlight.current = isList ? 'read' : 'write';
    setBusy(true); setError(''); setNameError(''); setNotice('');
    const turn = epoch.current;
    const current = () => turn === epoch.current && live.current.isCurrent();
    try {
      await action(current);
    } catch (cause) {
      if (!current()) return;
      const problem = cause as { status?: number; payload?: { code?: string } };
      if (problem?.payload?.code === 'PATTERN_NAME_TAKEN') {
        setNameError('You already have a pattern with this name at this pharmacy.');
      } else if (!isList && problem?.status === 400) {
        setError('Check the pattern name, Pay and Who sees it settings before saving. No pattern was changed.');
      } else {
        setRows([]); setMode({ kind: 'list' }); setReadFailed(true);
        if (isList) setError('Could not load shift patterns. Try again.');
        else if (problem?.payload?.code === 'PATTERN_CHANGED' || [401, 403, 404].includes(problem?.status ?? 0)) {
          setError('This pattern changed or is no longer available. Reload the list before trying again.');
        } else {
          setWriteUncertain(true);
          setError('Could not confirm the change. Reload the list to check before trying again.');
        }
      }
    } finally {
      inFlight.current = null;
      if (mounted.current) setBusy(false);
    }
  }
  const browse = () => {
    if (!allowed() || inFlight.current) return;
    setRows([]); setReadFailed(false); setMode({ kind: 'list' });
    void run(async current => {
      const result = await shiftPostingPatterns.list(pharmacyId);
      if (current()) { setRows(result); setWriteUncertain(false); }
    }, true);
  };
  const openSave = () => {
    if (!allowed() || inFlight.current || writeUncertain || !live.current.canSave) return;
    setName(''); setError(''); setNameError(''); setNotice(''); setMode({ kind: 'save' });
  };
  const edit = (kind: 'rename' | 'delete', row: PostingPatternSummary) => {
    if (!allowed() || inFlight.current || writeUncertain) return;
    setName(row.name); setError(''); setNameError(''); setNotice(''); setMode({ kind, row });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!mode || mode.kind === 'list' || !allowed() || inFlight.current || writeUncertain) return;
    const choice = mode, trimmed = name.trim();
    if (choice.kind !== 'delete' && (!trimmed || Array.from(trimmed).length > 80)) {
      setNameError('Enter a name of 1 to 80 characters.'); return;
    }
    void run(async current => {
      if (choice.kind === 'save') {
        if (!live.current.canSave) return;
        const draft = live.current.getDraft();
        if (draft.pharmacyId !== pharmacyId || draft.editingShiftId || draft.dedicatedUserId != null || !current()) return;
        await shiftPostingPatterns.create(pharmacyId, captureNamedPostingPattern(draft, trimmed, live.current.automaticEscalation));
        if (current()) { close(false); setNotice('Shift pattern saved.'); }
      } else if (choice.kind === 'rename') {
        const updated = await shiftPostingPatterns.rename(pharmacyId, choice.row.id, trimmed, choice.row.revision);
        if (current()) {
          setRows(previous => previous.map(row => row.id === updated.id ? { ...row, name: updated.name, revision: updated.revision } : row));
          setMode({ kind: 'list' }); setNotice('Shift pattern renamed.');
        }
      } else {
        await shiftPostingPatterns.remove(pharmacyId, choice.row.id, choice.row.revision);
        if (current()) {
          setRows(previous => previous.filter(row => row.id !== choice.row.id));
          setMode({ kind: 'list' }); setNotice('Shift pattern deleted.');
        }
      }
    });
  };
  if (!props.isCurrent()) return null;
  const dialogName = mode?.kind === 'save' ? 'Save as a shift pattern' : mode?.kind === 'rename' ? 'Rename shift pattern'
    : mode?.kind === 'delete' ? 'Delete shift pattern' : 'My shift patterns';
  return <Stack spacing={1} sx={{ mb: 2 }}>
    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
      <Button sx={patternAction} onClick={browse} disabled={blocked || busy}>My shift patterns</Button>
      {canSave && <Button sx={patternAction} onClick={openSave} disabled={blocked || busy || writeUncertain}>Save as a shift pattern</Button>}
    </Stack>
    {writeUncertain && !mode && <Alert severity="warning">Reload My shift patterns to check the previous change.</Alert>}
    {!mode && notice && <Alert severity="success" role="status">{notice}</Alert>}
    <Dialog open={Boolean(mode)} onClose={() => close()} fullWidth maxWidth="sm" aria-labelledby={title} aria-describedby={hint}>
      <DialogTitle id={title}>{dialogName}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2} component="form" id={`${title}-form`} onSubmit={submit} noValidate>
          <Typography id={hint} color="text.secondary">{pharmacyName}. Only you can use these patterns at this pharmacy.</Typography>
          {error && <Alert severity="error">{error}</Alert>}
          {mode && notice && <Alert severity="success" role="status">{notice}</Alert>}
          {busy && <Typography role="status">{mode?.kind === 'list' ? 'Loading shift patterns…' : 'Saving your change…'}</Typography>}
          {mode?.kind === 'list' && !busy && !readFailed && (!rows.length
            ? <Typography>No shift patterns yet. Save one from Review when creating a new shift.</Typography>
            : <Stack component="ul" spacing={1} sx={{ listStyle: 'none', m: 0, p: 0 }}>{rows.map(row =>
              <Stack component="li" key={row.id} spacing={0.75} sx={{ borderBottom: 1, borderColor: 'divider', pb: 1 }}>
                <Typography sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{row.name}</Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  <Button component="a" href={blocked ? undefined : hrefFor(row.id)} target="_blank" rel="noopener noreferrer"
                    variant="contained" sx={{ ...patternAction, width: { xs: '100%', sm: 'auto' } }}
                    aria-label={`Use ${row.name} in a new draft (opens in a new tab)`}
                    aria-disabled={blocked || undefined} onClick={event => { if (!allowed() || inFlight.current) event.preventDefault(); }}>
                    Use in a new draft (new tab)
                  </Button>
                  <Button sx={patternAction} disabled={blocked} onClick={() => edit('rename', row)} aria-label={`Rename ${row.name}`}>Rename</Button>
                  <Button sx={patternAction} variant="outlined" disabled={blocked} color="error" onClick={() => edit('delete', row)} aria-label={`Delete ${row.name}`}>Delete</Button>
                </Stack>
              </Stack>
            )}</Stack>)}
          {(mode?.kind === 'save' || mode?.kind === 'rename') && <>
            {mode.kind === 'save' && <Typography>Save job details, pay, audience preferences and automatic widening interval. Dates, per-date rates, manual widening times, fees and payment details are not saved. Check the description for old dates or personal details.</Typography>}
            <TextField autoFocus label="Pattern name" value={name} onChange={event => { setName(event.target.value); setNameError(''); }}
              disabled={busy || blocked} error={Boolean(nameError)} helperText={nameError || '1 to 80 characters'} fullWidth />
          </>}
          {mode?.kind === 'delete' && <Typography>Delete “{mode.row.name}”? This does not change any draft, posted shift or payment.</Typography>}
          {mode?.kind === 'list' && !busy && !readFailed && rows.length > 0 && <Typography color="text.secondary">
            Add new dates. Check pay, who sees the shift and when, and any fees before posting.
          </Typography>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button sx={patternAction} key={mode?.kind} autoFocus={mode?.kind === 'delete'} onClick={() => close()}>{mode?.kind === 'list' ? 'Close' : 'Cancel'}</Button>
        {mode?.kind === 'list' && readFailed && <Button sx={patternAction} disabled={busy || blocked} onClick={browse}>Reload list</Button>}
        {mode && mode.kind !== 'list' && <Button sx={patternAction} type="submit" form={`${title}-form`} disabled={busy || blocked} variant="contained"
          color={mode.kind === 'delete' ? 'error' : 'primary'}>
          {mode.kind === 'delete' ? 'Delete pattern' : mode.kind === 'rename' ? 'Save name' : 'Save pattern'}
        </Button>}
      </DialogActions>
    </Dialog>
  </Stack>;
}
