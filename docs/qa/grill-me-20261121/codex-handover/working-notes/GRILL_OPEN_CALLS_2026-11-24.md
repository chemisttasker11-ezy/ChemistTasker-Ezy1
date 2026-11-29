# Grill Me: decisions waiting for your yes (24 Nov 2026)

These are the calls Claude made where your answer left a gap. Reply with "OK" or the change for each number, in the same pass as your answers to GM-06..GM-27.

| # | Area | The decision | What was chosen | Where recorded |
|---|---|---|---|---|
| 1 | Booking (GM02-Q21-R1) | Can a worker whose AHPRA registration is **suspended or rejected** be booked on your chain or organisation shifts? | Yes, you only get a notice. Suspended pharmacists can't legally practise, so this is the one to look at first. | `OWNER_DECISION_LEDGER.md:321` |
| 2 | Booking | Your own staff and internal roster | No credential check at all, and no notice | `GRILL_REVIEW_FIX_SESSIONS:58,62` |
| 3 | Booking | How many credential notices per booking | One per worker per shift | `GRILL_REVIEW_FIX_SESSIONS:62` |
| 4 | Booking | A worker who applies to a chain shift themselves | Still has to pass the check (your rule covers what you do, not what the worker does) | `GRILL_REVIEW_FIX_SESSIONS:62` |
| 5 | Payments | A card payment that arrives after the payment deadline | No booking; the payment is flagged for a manual refund. No automatic refund yet. | `GRILL_CODEX_SESSION_HANDOVER:51` |
| 6 | Sign-in (GM-01) | The two-hour session when "keep me signed in" is unticked | Websites only; the Expo app is exempt | GM-01 ledger |
| 7 | Sign-in (GM-01) | A sign-out that couldn't reach the server | Retried before the next sign-in; dropped after 90 days | `GRILL_REVIEW_FIX_SESSIONS:47` |
| 8 | Talent (GM-18) | Who sees the poster's name on a talent post | Hidden from everyone except the author | `GRILL_BUILD_HANDOVER:24` |
| 9 | Pharmacy anonymity (GM-24) | Who sees the pharmacy's name on a shift | Hidden from workers until they are booked | `GRILL_BUILD_HANDOVER:25` |
| 10 | Onboarding (GM02-Q05) | Explorers without full checks | They can keep applying; the upgrade path shows at offer and acceptance | `GM02_HANDOVER:33` |
| 11 | Onboarding (GM02-Q06) | AHPRA recheck when a check is recent | Skipped if a confirmed check is under 7 days old (desktop checker only) | `GM02_HANDOVER:33` |
| 12 | Onboarding (GM02-Q07) | AHPRA register unreadable after an earlier OK | Stays OK; admins are told after 3 unreadable results in a row. A confirmed lapse goes to support review with notices to the worker and manager. Suspension still auto-cancels bookings. | `GM02_HANDOVER:33` |
| 13 | Onboarding (GM02-Q08/09) | Asking a worker for ID or cover before acceptance | It holds the worker's acceptance only, not payment | `GM02_HANDOVER:33` |
| 14 | Onboarding (GM02-Q09) | Who must have indemnity cover | Pharmacists and interns | `GM02_HANDOVER:33` |
| 15 | Onboarding (GM02-R01) | When the seven-year retention clock starts for non-ID evidence | At account closure, or when the document is replaced | `GM02_HANDOVER:33` |
| 16 | Onboarding | An indemnity certificate that is replaced | The old file is kept (the full retention record waits for GM-26) | `GRILL_CODEX_SESSION_HANDOVER:54` |
| 17 | Pharmacy setup (GM02-Q11) | Where the ABN check applies | Public posting only; chain and organisation posting unchanged | `GM02_HANDOVER:33` |
| 18 | Kiosk (B64) | Where kiosk and PIN notice links open | The Vite app; the Next site only redirects | `GRILL_CODEX_SESSION_HANDOVER:21` |
| 19 | Booking (session D) | Your own staff applying to your **anonymous public** shift | Exempt from the credential check, the same as on your own roster, so a suspended employee could apply. Before this build the public check refused them. | `GRILL_REVIEW_FIX_SESSIONS` Result D open point 1 |

## Still open for discussion (your answer said "discuss")
- GM-05 Q-07 and Q-11: the admin-first route for switching a person to worker (worker-first is the baseline). `OWNER_DECISION_LEDGER.md:175`
- GM-03 Q07: the named proprietor pharmacist, their checks and the SMS flow. `OWNER_DECISION_LEDGER.md:231`
- GM-04 Q02: how many chains a pharmacy can belong to, and the group structure. Regions stay outside shift escalation. `OWNER_DECISION_LEDGER.md:269`
