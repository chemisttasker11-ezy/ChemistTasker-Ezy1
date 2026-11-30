'use client';

import { Box, Divider, Typography } from '@mui/material';

/** GM26-Q39: one plain-language disclosure shared by both public website shells. */
export default function InformationVisibility() {
  return <Box component="section" aria-labelledby="information-visibility-heading" sx={{ mt: 5 }}>
    <Divider sx={{ mb: 4 }} />
    <Typography id="information-visibility-heading" component="h2" variant="h4" gutterBottom>
      Who can see your information
    </Typography>
    <Typography paragraph color="text.secondary">
      This guide explains information sharing in ChemistTasker. It is separate from the version of the privacy policy shown above.
      Access depends on the current account, pharmacy relationship and booking status.
    </Typography>
    {[
      ['Public shift and talent boards', 'Visitors can see the public details you choose to publish, such as the role, work dates, general location and advertised terms. Public talent posts hide the worker’s identity and direct contact details. Anonymous pharmacy posts hide the pharmacy name and street address until a booking is confirmed. Avoid including private information in descriptions or photos.'],
      ['Applications, offers and confirmed bookings', 'Authorized pharmacy managers can see the worker identity needed to make and confirm an offer. The booked worker can see the pharmacy details and the agreed work terms after payment or trial confirmation. An application or unpaid acceptance does not by itself reveal an anonymous pharmacy. A private share link still requires sign-in and permission for its current audience.'],
      ['Explorers and people new to pharmacy', 'Explorer public posts remain anonymous, including posts by younger users. An Explorer can choose to share a CV and contact details with an authorized pharmacy connection. A direct staff invitation explains the role upgrade and asks for consent; it does not grant administrator access.'],
      ['Pharmacy teams, rosters and time records', 'Current pharmacy and organization permissions control access to team information, rosters and attendance. Workers can access their own work history. Managers can access the records needed for the pharmacies they manage. A booked outside worker’s communication-calendar access is limited to their working dates and excludes birthdays.'],
      ['Personal calendars and availability', 'Linking a device calendar is optional and requires permission. Work export contains your eligible work shifts. Import shares busy intervals for availability; personal event titles, descriptions, guests and locations are not sent to ChemistTasker. Pharmacy communication events, birthdays, private work notes and colleagues’ information are excluded from personal calendar synchronization. Imported busy times do not automatically cancel a confirmed booking.'],
      ['Messages and reports', 'Chat access depends on your current team, favourite or confirmed-booking relationship. Losing access does not erase retained history. Authorized moderators and support staff can review reported content. A private block and its reason are not displayed to the person being blocked.'],
      ['Invoices, cancellations and support', 'Invoice parties and authorized managers can see the financial records they are entitled to access. Both parties can receive a cancellation or dispute summary. Private supporting evidence is restricted to authorized support review. Support and administrator actions are recorded so decisions can be reviewed.'],
      ['Verification and retained records', 'Identity uploads are used for verification and removed after the check; limited verification results can remain. Other documents and financial records have separate retention requirements. Account deletion includes a waiting period and preserves required financial and audit records while removing or anonymizing personal details that are no longer needed.'],
      ['Your choices and questions', 'You can manage notification choices, review account access and withdraw optional personal-calendar permission. Essential account, security, booking and financial notices may still be required. If information appears to be visible to the wrong person, contact support through the contact details in the privacy policy.'],
    ].map(([heading, body]) => <Box key={heading} sx={{ mt: 3 }}>
      <Typography component="h3" variant="h6" gutterBottom>{heading}</Typography>
      <Typography paragraph>{body}</Typography>
    </Box>)}
  </Box>;
}
