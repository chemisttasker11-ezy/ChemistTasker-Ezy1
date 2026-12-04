import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { chatDomain } from '@chemisttasker/shared-core';

export function BlockContactDialog({ roomId, userId, onClose, onBlocked }: {
  roomId: number; userId: number; onClose: () => void; onBlocked: () => void;
}) {
  const [currentSession] = useState(() => chatDomain.captureChatPreferenceSession());
  const mounted = useRef(false);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const current = () => mounted.current && currentSession();
  const submit = async () => {
    if (!current() || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      await chatDomain.blockChatContact(roomId, userId);
      if (current()) onBlocked();
    } catch {
      if (current()) setError('Unable to block this contact. Check your access or connection and retry.');
    } finally {
      lock.current = false;
      if (current()) setBusy(false);
    }
  };
  return <Dialog open onClose={() => { if (!busy) onClose(); }} fullWidth maxWidth="xs">
    <DialogTitle>Block direct messages?</DialogTitle>
    <DialogContent>
      <Typography>Neither of you will be able to send direct messages to the other. Your direct conversation will be hidden from you, not deleted. Shared pharmacy and team chats are unaffected. You can unblock this contact in chat settings.</Typography>
      {error && <Alert severity="error">{error}</Alert>}
    </DialogContent>
    <DialogActions><Button disabled={busy} onClick={onClose}>Cancel</Button><Button color="error" disabled={busy} onClick={() => void submit()}>{busy ? 'Blocking…' : 'Block'}</Button></DialogActions>
  </Dialog>;
}

export function BlockedContactsPanel({ onChanged }: { onChanged?: () => void }) {
  const [session] = useState(() => chatDomain.captureChatPreferenceSession());
  const mounted = useRef(false);
  const lock = useRef(false);
  const [rows, setRows] = useState<chatDomain.BlockedChatContact[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = () => mounted.current && session();
  const load = async () => {
    if (!current() || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { const data = await chatDomain.getBlockedChatContacts(); if (current()) setRows(data.results); }
    catch { if (current()) setError('Unable to load blocked contacts.'); }
    finally { lock.current = false; if (current()) setBusy(false); }
  };
  useEffect(() => { mounted.current = true; void load(); return () => { mounted.current = false; }; }, []);
  const unblock = async (id: number) => {
    if (!current() || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await chatDomain.unblockChatContact(id); if (current()) { setRows(previous => previous?.filter(row => row.user_id !== id) ?? null); onChanged?.(); } }
    catch { if (current()) setError('Unable to unblock contact. Please retry.'); }
    finally { lock.current = false; if (current()) setBusy(false); }
  };
  return <Stack spacing={1}>
    <Typography variant="subtitle1">Blocked contacts</Typography>
    {busy && <Typography role="status">Working…</Typography>}
    {error && <Alert severity="error">{error}</Alert>}
    {rows === null && !busy && <Button onClick={() => void load()}>Retry</Button>}
    {rows?.length === 0 && <Typography variant="body2">No blocked contacts.</Typography>}
    {rows?.map(row => <Stack key={row.user_id} direction="row" alignItems="center" justifyContent="space-between">
      <Typography variant="body2">{row.name}</Typography><Button disabled={busy} onClick={() => void unblock(row.user_id)}>Unblock</Button>
    </Stack>)}
  </Stack>;
}
