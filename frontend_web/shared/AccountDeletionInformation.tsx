import { Alert, Box, Button, Typography } from '@mui/material';

export default function AccountDeletionInformation({ accountState, deletionDueAt, cleanupPending }: { accountState?: string | null; deletionDueAt?: string | null; cleanupPending?: boolean }) {
  const due = deletionDueAt ? new Date(deletionDueAt) : null;
  return <>
    {accountState === 'PAUSED' && <Alert severity="success" sx={{ mt: 3 }}>Your pause is saved and you have been signed out. Sign in normally and open your profile when you want to resume.</Alert>}
    {accountState === 'DELETION_PENDING' && <Alert severity="success" sx={{ mt: 3 }}>
      Your deletion request is saved. {due && !Number.isNaN(due.getTime()) ? `The 30-day waiting period ends ${due.toLocaleString()}. ` : ''}
      Sign in normally to review the request, recover any unfinished cleanup, or cancel it before personal data is erased.
    </Alert>}
    {accountState === 'DELETION_PENDING' && cleanupPending && <Alert severity="warning" sx={{ mt: 2 }}>Closing interests and offers is still pending. Sign in to your profile to retry; the saved deletion date will stay the same.</Alert>}
    {accountState && <Button href="/login" variant="contained" sx={{ mt: 2 }}>Sign in to review my account</Button>}
    <Box sx={{ mt: 3 }}>
      <Typography component="h2" variant="h5">Pause first, or request deletion</Typography>
      <Typography paragraph>Open your profile in the web dashboard or phone app and choose “Pause or delete your account”. A pause keeps your profile and history and stops new work and connections. You can sign in normally and choose to resume.</Typography>
      <Typography paragraph>If you prefer deletion, give a reason and confirm your request. Resolve confirmed bookings through the normal cancellation workflow first, including any applicable fees. Ordinary internal roster assignments remain in your employment history; tell your pharmacy about changes to your availability.</Typography>
    </Box>
    <Box sx={{ mt: 3 }}>
      <Typography component="h2" variant="h5">The 30-day waiting period</Typography>
      <Typography paragraph>Your interests and offers close when the request is accepted. Previous sessions and personal-calendar permissions are revoked. New work and connections remain paused. You can sign in with your usual security checks to review the request or cancel it before personal data is erased.</Typography>
      <Typography paragraph>After 30 days, your account is closed and editable personal details are deleted or anonymized. Contact details, CVs and profile photos are removed. Government identity documents are deleted after their verification result; they are excluded from the seven-year retention of other required records.</Typography>
    </Box>
    <Box sx={{ mt: 3 }}>
      <Typography component="h2" variant="h5">Records that remain</Typography>
      <Typography paragraph>Required invoices, financial records and verification proof are retained for seven years. Booking and employment history remain where needed to preserve those records. We retain the information required for the record and remove unnecessary personal details. Minimal administration action history is kept permanently.</Typography>
    </Box>
    <Box sx={{ mt: 3 }}>
      <Typography component="h2" variant="h5">If you cannot access your account</Typography>
      <Typography paragraph>Email <a href="mailto:info@chemisttasker.com?subject=Account%20Deletion">info@chemisttasker.com</a> with the subject “Account Deletion” and your registered email address. Support will verify account ownership before acting.</Typography>
    </Box>
  </>;
}
