import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, IconButton, InputLabel, MenuItem, Select, Stack, Tooltip, Typography } from '@mui/material';
import { Shield } from 'lucide-react';
import { chatDomain } from '@chemisttasker/shared-core';
import { ChatReportDialog } from './ChatReportDialog';
import { BlockContactDialog } from './ChatPrivacyControls';

type Person = { id: number; name: string };

/** Participant safety is available even before a message exists or after writes close. */
export function ConversationSafetyControl({ roomId, currentUserId, isDirect, onBlocked }: {
  roomId: number; currentUserId?: number; isDirect: boolean; onBlocked?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<Person[]>([]);
  const [selected, setSelected] = useState<number | ''>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [action, setAction] = useState<'report' | 'block' | null>(null);
  const [sessionCurrent] = useState(() => chatDomain.captureChatPreferenceSession());
  const mounted = useRef(false);
  const lock = useRef(false);
  const current = () => mounted.current && sessionCurrent();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const load = async () => {
    if (!current() || lock.current) return;
    lock.current = true; setBusy(true); setError(''); setPeople([]); setSelected('');
    try {
      const [room, participants] = await Promise.all([
        chatDomain.getRoomDetail(roomId), chatDomain.fetchChatParticipants(),
      ]);
      if (!current()) return;
      const memberIds = new Set(room.participant_ids || []);
      const unique = new Map<number, Person>();
      for (const participant of participants) {
        const user = participant.userDetails;
        if (!memberIds.has(participant.membership_id) || !user.id || user.id === currentUserId) continue;
        unique.set(user.id, { id: user.id, name: `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'Participant' });
      }
      const rows = [...unique.values()];
      setPeople(rows);
      if (rows.length === 1) setSelected(rows[0].id);
    } catch {
      if (current()) setError('Unable to load participants. Check your connection and access, then retry.');
    } finally {
      lock.current = false;
      if (current()) setBusy(false);
    }
  };
  const choose = (next: 'report' | 'block') => {
    if (current() && !busy && people.some(person => person.id === selected)) {
      setOpen(false); setAction(next);
    }
  };
  return <>
    <Tooltip title="Conversation safety">
      <IconButton aria-label="Conversation safety" sx={{ width: 40, height: 40 }}
        onClick={() => { if (current()) { setOpen(true); void load(); } }}><Shield size={18} /></IconButton>
    </Tooltip>
    <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
      <DialogTitle>Conversation safety</DialogTitle>
      <DialogContent><Stack spacing={2} sx={{ pt: 1 }}>
        <Typography variant="body2">You can report a participant even when this conversation is empty or read-only.</Typography>
        {busy && <Typography role="status">Loading participants…</Typography>}
        {error && <Alert severity="error" action={<Button onClick={() => void load()}>Retry</Button>}>{error}</Alert>}
        {!busy && !error && people.length === 0 && <Alert severity="info">No other participants are available to report.</Alert>}
        {people.length > 0 && <FormControl fullWidth disabled={busy}>
          <InputLabel id="chat-safety-person">Participant</InputLabel>
          <Select labelId="chat-safety-person" label="Participant" value={selected}
            onChange={event => setSelected(Number(event.target.value))}>
            {people.map(person => <MenuItem key={person.id} value={person.id}>{person.name}</MenuItem>)}
          </Select>
        </FormControl>}
        {isDirect && <Typography variant="body2">Blocking hides this direct conversation from you. Shared team chats remain available.</Typography>}
      </Stack></DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 0.5 }}>
        <Button onClick={() => setOpen(false)}>Close</Button>
        {isDirect && <Button color="error" disabled={!selected || busy} onClick={() => choose('block')}>Block direct messages</Button>}
        <Button variant="contained" disabled={!selected || busy} onClick={() => choose('report')}>Report participant</Button>
      </DialogActions>
    </Dialog>
    {action === 'report' && selected && <ChatReportDialog target={{ kind: 'user', roomId, userId: selected }} onClose={() => setAction(null)} />}
    {action === 'block' && selected && <BlockContactDialog roomId={roomId} userId={selected}
      onClose={() => setAction(null)} onBlocked={() => { setAction(null); onBlocked?.(); }} />}
  </>;
}
