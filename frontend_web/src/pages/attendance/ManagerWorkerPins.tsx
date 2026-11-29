import { useEffect, useState } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from "@mui/material";
import { attendance } from "@chemisttasker/shared-core";

type Worker = { membership_id: number; name: string; locked: boolean; needs_setup: boolean };
export default function ManagerWorkerPins({ pharmacyId }: { pharmacyId: number }) {
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<{worker: Worker; action: "unlock" | "reset"} | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true); setError("");
    attendance.getManagerWorkerPins(pharmacyId).then(data => { if (active) setWorkers(data.workers); })
      .catch(() => { if (active) setError("Unable to load worker PINs."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [pharmacyId, version]);
  const submit = async () => {
    if (!choice || busy) return;
    setBusy(true); setError("");
    try { await attendance.manageWorkerPin(choice.worker.membership_id, choice.action); setChoice(null); setVersion(v => v + 1); }
    catch { setError("Unable to update this PIN. Try again."); }
    finally { setBusy(false); }
  };
  return <Box component="section" sx={{ mt: 4 }}>
    <Typography component="h2" variant="h6">Manage staff PINs</Typography>
    <Typography variant="body2">An offline terminal may keep its local lock or old PIN until its offline authorization expires or the worker is re-enrolled.</Typography>
    {error && <Alert severity="error">{error} <Button onClick={() => setVersion(v => v + 1)}>Retry</Button></Alert>}
    {loading ? <Typography>Loading worker PINs…</Typography> : !error && !workers.length ? <Typography>No worker PINs configured.</Typography> : workers.map(worker => <Stack key={worker.membership_id} direction="row" alignItems="center" flexWrap="wrap" spacing={1} sx={{ my: 1 }}>
      <Typography sx={{ flexGrow: 1 }}>{worker.name}{worker.locked ? " · Locked" : worker.needs_setup ? " · New PIN needed" : ""}</Typography>
      <Button aria-label={`Unlock ${worker.name}’s PIN`} disabled={!worker.locked || busy} onClick={() => setChoice({worker, action: "unlock"})}>Unlock</Button>
      <Button aria-label={`Reset ${worker.name}’s PIN`} disabled={busy} onClick={() => setChoice({worker, action: "reset"})}>Reset</Button>
    </Stack>)}
    <Dialog open={!!choice} onClose={busy ? undefined : () => setChoice(null)}>
      <DialogTitle>{choice?.action === "reset" ? "Reset" : "Unlock"} {choice?.worker.name}’s PIN?</DialogTitle>
      <DialogContent><Typography>{choice?.action === "reset" ? "The worker must choose a new PIN in the app or at the kiosk." : "This clears the online lock."} An offline terminal may retain its local PIN and lock until offline authorization expires or the worker is re-enrolled.</Typography></DialogContent>
      <DialogActions><Button disabled={busy} onClick={() => setChoice(null)}>Cancel</Button><Button disabled={busy} onClick={() => void submit()}>Confirm</Button></DialogActions>
    </Dialog>
  </Box>;
}
