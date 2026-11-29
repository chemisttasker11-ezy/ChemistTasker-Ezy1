import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import { Bell, BellOff } from 'lucide-react';
import { chatDomain } from '@chemisttasker/shared-core';
import { BlockedContactsPanel } from './ChatPrivacyControls';

type State = Awaited<ReturnType<typeof chatDomain.getChatMute>>;
type Duration = Parameters<typeof chatDomain.setChatMute>[0];

/** Each mounted control belongs to one authenticated account and one scope. */
export function ChatMuteControl({ roomId, onBlocksChanged }: { roomId?: number; onBlocksChanged?: () => void }) {
  const label = roomId === undefined ? 'All chat notifications' : 'Conversation notifications';
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const mounted = useRef(false);
  const [sessionCurrent] = useState(() => chatDomain.captureChatPreferenceSession());
  const current = () => mounted.current && sessionCurrent();
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const load = async () => {
    if (!current() || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await chatDomain.getChatMute(roomId);
      if (current()) setState(result);
    } catch {
      if (current()) { setState(null); setError('Unable to load notification preferences. Please retry.'); }
    } finally {
      lock.current = false;
      if (current()) setBusy(false);
    }
  };
  const save = async (duration: Duration) => {
    if (!current() || lock.current || !state) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await chatDomain.setChatMute(duration, roomId);
      if (current()) setState(result);
    } catch {
      if (current()) setError('Unable to save notification preferences. Please retry.');
    } finally {
      lock.current = false;
      if (current()) setBusy(false);
    }
  };
  const muted = state?.muted === true && (!state.muted_until || Date.parse(state.muted_until) > Date.now());
  return <>
    <Tooltip title={label}>
      <IconButton aria-label={label} sx={{ width: 40, height: 40 }} onClick={() => { setOpen(true); void load(); }}>
        {muted ? <BellOff size={18} /> : <Bell size={18} />}
      </IconButton>
    </Tooltip>
    <Dialog open={open} onClose={() => { if (!busy) setOpen(false); }} fullWidth maxWidth="xs">
      <DialogTitle>{label}</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          <Typography variant="body2">Silence new-message notifications without deleting messages or unread history. Muting all chats also silences individual conversations.</Typography>
          {busy && <Typography role="status">Working…</Typography>}
          {error && <Alert severity="error">{error}</Alert>}
          {state && <Typography role="status">{muted ? (state.muted_until ? 'Muted until ' + new Date(state.muted_until).toLocaleString() : 'Muted until you turn it off') : 'Not muted for this scope'}</Typography>}
          {!state && !busy && <Button onClick={() => void load()}>Retry</Button>}
          {state && chatDomain.CHAT_MUTE_CHOICES.map(choice => (
            <Button key={choice.value} disabled={busy} variant="outlined" onClick={() => void save(choice.value)}>{choice.label}</Button>
          ))}
          {roomId === undefined && open && <BlockedContactsPanel onChanged={onBlocksChanged} />}
        </Stack>
      </DialogContent>
      <DialogActions><Button disabled={busy} onClick={() => setOpen(false)}>Close</Button></DialogActions>
    </Dialog>
  </>;
}
