import { Stack, Typography } from '@mui/material';
import { leavePayTreatmentLines, type WorkforceLeavePayTreatment } from '@chemisttasker/shared-core';

export default function LeavePayTreatment({ value }: { value?: WorkforceLeavePayTreatment }) {
  return <Stack spacing={0.5} sx={{ mt: 1 }}>
    {leavePayTreatmentLines(value).map((line, index) => <Typography key={index} variant="body2" color={index ? 'text.secondary' : 'text.primary'} fontWeight={index ? undefined : 700}>{line}</Typography>)}
  </Stack>;
}
