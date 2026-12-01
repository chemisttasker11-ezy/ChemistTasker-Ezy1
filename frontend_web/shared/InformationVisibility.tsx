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
      ['Invoices, cancellations and support',
        'Invoice parties and authorized managers can see the financial records they are entitled to access. Both parties can receive a cancellation or dispute summary. Private supporting evidence is restricted to authorized support review.',
        'A minimal history of support decisions and administrator actions is kept permanently so decisions can be reviewed. This action history records reasons and outcomes without copying private evidence, message bodies or contact details. Private supporting evidence is handled separately; its deletion rules are still under review.',
      ],
      ['Verification and retained records',
        'Government identity document images are used for verification and then removed. A limited result of the check can remain. Other required verification evidence has separate retention requirements.',
        'A referee with a valid invitation can see the candidate’s name, the role being applied for and the name listed for the referee. The candidate can see whether the reference was confirmed or rejected. Staff with permission to review references can see submitted answers.',
        'For referee requests affected by account erasure, free-text referee responses and matching nominee contact details are removed, and invitations are removed or revoked. A minimal record of a completed confirmation or rejection can remain.',
        'After the 30-day waiting period, account deletion removes or anonymizes personal details that are no longer needed. Required financial records remain under the seven-year retention policy. The start date for that retention period is still being finalized; account deletion does not set an automatic deletion date for those financial records.',
        'Where required financial records would otherwise lose their account-holder identity, we retain an encrypted copy of the account holder’s name and email recorded at deletion. The original details recorded on required invoices and confirmed bookings are retained.',
      ],
      ['Your choices and questions', 'You can manage notification choices, review account access and withdraw optional personal-calendar permission. Essential account, security, booking and financial notices may still be required. If information appears to be visible to the wrong person, contact support through the contact details in the privacy policy.'],
    ].map(([heading, ...paragraphs]) => <Box key={heading} sx={{ mt: 3 }}>
      <Typography component="h3" variant="h6" gutterBottom>{heading}</Typography>
      {paragraphs.map(body => <Typography key={body} paragraph>{body}</Typography>)}
    </Box>)}
  </Box>;
}
