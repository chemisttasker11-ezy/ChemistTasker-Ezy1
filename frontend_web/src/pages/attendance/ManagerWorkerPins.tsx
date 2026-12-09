import { useEffect, useRef, useState } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from "@mui/material";
import { ApiError, attendance } from "@chemisttasker/shared-core";

type Worker = { membership_id: number; name: string; locked: boolean; needs_setup: boolean };
const target = { minHeight: 44, "&.Mui-focusVisible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: 2 } };

export default function ManagerWorkerPins({ pharmacyId }: { pharmacyId: number }) {
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [error, setError] = useState("");
  const [accessDenied, setAccessDenied] = useState(false);
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<{worker: Worker; action: "unlock" | "reset"} | null>(null);
  const [version, setVersion] = useState(0);
  const activeScope = useRef(true);
  const inFlight = useRef(false);
  useEffect(() => {
    activeScope.current = true;
    return () => { activeScope.current = false; };
  }, []);
  useEffect(() => {
    let active = true;
    setLoading(true); setError(""); setAccessDenied(false); setWorkers([]); setChoice(null);
    attendance.getManagerWorkerPins(pharmacyId).then(data => {
        if (!Array.isArray(data?.workers)) throw new Error("Invalid worker PIN response");
        if (active) setWorkers(data.workers);
      })
      .catch((failure: unknown) => {
        if (!active) return;
        if (failure instanceof ApiError && failure.status === 403) setAccessDenied(true);
        else setError("Unable to load worker PINs. Check your connection and try again.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [pharmacyId, version]);
  const submit = async () => {
    if (!choice || busy || inFlight.current || loading || error || !activeScope.current) return;
    inFlight.current = true;
    setBusy(true); setError(""); setSuccess("");
    try {
      await attendance.manageWorkerPin(choice.worker.membership_id, choice.action);
      if (!activeScope.current) return;
      setSuccess(choice.action === "reset" ? "PIN reset. The worker can set a new PIN online." : "Online PIN lock cleared.");
      setWorkers([]); setLoading(true); setChoice(null); setVersion(v => v + 1);
    } catch {
      if (activeScope.current) {
        setChoice(null); setWorkers([]); setError("Unable to verify the PIN update. Refresh before trying again.");
      }
    } finally {
      inFlight.current = false;
      if (activeScope.current) setBusy(false);
    }
  };
  if (accessDenied) return null;
  return <Box component="section" aria-busy={loading || busy} sx={{ mt: 4 }}>
    <Typography component="h2" variant="h6">Manage staff PINs</Typography>
    <Typography variant="body2" color="text.secondary">An offline terminal may keep its local lock or old PIN until its offline authorization expires or the worker is re-enrolled.</Typography>
    {success && <Alert severity="success" role="status">{success}</Alert>}
    {error && <Alert severity="error">{error} <Button sx={target} disabled={busy || loading} onClick={() => setVersion(v => v + 1)}>Retry</Button></Alert>}
    {loading ? <Typography role="status">Loading worker PINs…</Typography> : error ? null : !workers.length ? <Typography>No worker PINs configured.</Typography> : workers.map(worker => <Stack key={worker.membership_id} direction={{xs:"column",sm:"row"}} alignItems={{xs:"stretch",sm:"center"}} spacing={1} sx={{ my: 1 }}>
      <Box sx={{ flexGrow: 1 }}><Typography>{worker.name}</Typography><Typography variant="body2" color="text.secondary">{worker.locked ? "Locked" : worker.needs_setup ? "New PIN needed" : "Ready"}</Typography></Box>
      <Stack direction="row" spacing={1}>
        <Button sx={target} aria-label={`Unlock ${worker.name}’s PIN`} disabled={!worker.locked || busy} onClick={() => setChoice({worker, action: "unlock"})}>Unlock</Button>
        <Button sx={target} aria-label={`Reset ${worker.name}’s PIN`} disabled={busy} onClick={() => setChoice({worker, action: "reset"})}>Reset</Button>
      </Stack>
    </Stack>)}
    <Dialog open={!!choice} onClose={busy ? undefined : () => setChoice(null)}>
      <DialogTitle>{choice?.action === "reset" ? "Reset" : "Unlock"} {choice?.worker.name}’s PIN?</DialogTitle>
      <DialogContent><Typography>{choice?.action === "reset" ? "The worker must choose a new PIN in the app or at the kiosk." : "This clears the online lock."} An offline terminal may retain its local PIN and lock until offline authorization expires or the worker is re-enrolled.</Typography></DialogContent>
      <DialogActions><Button sx={target} disabled={busy} onClick={() => setChoice(null)}>Cancel</Button><Button sx={target} variant="contained" disabled={busy || loading || Boolean(error)} onClick={() => void submit()}>{choice?.action === "reset" ? "Reset PIN" : "Unlock PIN"}</Button></DialogActions>
    </Dialog>
  </Box>;
}
