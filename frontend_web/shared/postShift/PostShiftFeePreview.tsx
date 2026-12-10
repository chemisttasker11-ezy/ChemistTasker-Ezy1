import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Stack, Typography } from '@mui/material';
import { previewShiftPostingFee, type ShiftPostingFeePreview } from '@chemisttasker/shared-core';

type Props = { pharmacyId: number | ''; employmentType: string; dates: string[];
  editingShiftId?: number | string | null; scopeKey: string };

/** An estimate only; the accepted-work checkout remains the charge authority. */
export default function PostShiftFeePreview(props: Props) {
  const { pharmacyId, employmentType, editingShiftId, scopeKey } = props;
  const dates = [...new Set(props.dates)].sort();
  const requestKey = JSON.stringify([scopeKey, pharmacyId, employmentType, dates, editingShiftId ?? null]);
  const [reply, setReply] = useState<{ key: string; value: ShiftPostingFeePreview } | null>(null);
  const [failedRequestKey, setFailedRequestKey] = useState<string | null>(null);
  const title = useRef<HTMLParagraphElement>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setReply(null); setFailedRequestKey(null);
    if (pharmacyId) {
      void previewShiftPostingFee(pharmacyId, { employmentType, dates, editingShiftId }).then(value => {
        if (current) setReply({ key: requestKey, value });
      }).catch(() => {
        if (current) setFailedRequestKey(requestKey);
      });
    }
    return () => { current = false; };
    // The key includes every request field, including the account scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey, retry]);
  const value = reply?.key === requestKey ? reply.value : null;
  const failed = failedRequestKey === requestKey;
  return <Alert severity={failed ? 'warning' : 'info'} sx={{ mt: 2 }}>
    <Stack spacing={1} aria-live="polite">
      <Typography ref={title} tabIndex={-1} fontWeight={700}
        sx={{ '&:focus-visible': { outline: '2px solid var(--ct-accent-strong)', outlineOffset: 3, borderRadius: 1 } }}>
        Platform fee estimate
      </Typography>
      {!pharmacyId ? <Typography>Choose a pharmacy to review its current fees.</Typography>
        : failed ? <>
          <Typography>We couldn’t load the fee estimate.</Typography>
          <Button sx={{ minHeight: 44 }} onClick={() => {
            // Keep keyboard and screen-reader focus here when Retry becomes loading text.
            title.current?.focus({ preventScroll: true });
            setRetry(n => n + 1);
          }}>Retry fee estimate</Button>
        </>
        : !value ? <Typography role="status">Loading the current fee estimate…</Typography>
        : value.lines.map((line, index) => <Typography key={index}>{line}</Typography>)}
    </Stack>
  </Alert>;
}
