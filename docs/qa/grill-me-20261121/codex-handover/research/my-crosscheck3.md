# Part 3 cross-check (orchestrator notes)

Part 3 file = parts 1+2 unchanged + 35 new: GM-20 (19 incl. W01) and GM-22 (13 + OD-14). GM20-Q15 not answered.

## Clashes / clarifications
1. Direct chat closing: GM20-Q01 "close after 5 days after the last shift" vs GM20-Q03 "last shift date ends with extra 7 days". My call: 7 days after the last booked shift ends; history kept read-only.
2. Notice preferences vs must-send notices: GM22-20 (people choose how each notice arrives) and GM20-Q18 (tag emails opt-in) vs GM22-23 (email + app for every money change), GM22-24 (emails for restrictions). My call: money, restrictions/account, security and booking confirmations/cancellations always go by app + email; everything else choosable per type; chat has its own mute (GM20-Q04/Q10) separate from alerts (GM22-28).
3. Decision 24 narrows: with chat only after payment for non-team parties (GM20-Q01/Q02), there is no pre-booking chat with public locums. Masking stays for talent posts, shift cards/descriptions and application/offer notes; emails hidden in every chat (GM20-Q08).
4. Pharmacy name reveal (GM22-27, GM-11-Q08, decision 22): code today reveals an anonymous pharmacy when the worker's offer is ACCEPTED (`shifts/pharmacy_visibility.py:18-27`), i.e. before payment. With open-until-paid several workers can accept, so several would learn the name. Change in M1: reveal only on slot assignment (payment or trial confirmation).
5. Reminders 24 h and 2 h before confirmed shifts (GM22-05): posted shifts only, or internal roster too? My call: both (own staff get the same reminders for published roster shifts).

## Placement
- New M14 Notifications foundation: catalogue (GM22-21), per-type channel preferences + always-on list, alerts page with "see all", delivery log with dedupe/retry (GM22-26), 24/2 h reminders, replacing reminders on change. Wave 1 (own files: notifications/), others register notices with it.
- New M15 Chat: work-connection rule, booking channel opened at payment and closed 7 days after last shift, owners/admins start groups, report/block/mute with durations, admin remove, hide emails, virus checks, full emoji, poster checks in wider hubs, phone public hub area -> browser. Wave 2 after M1 (booking-confirmed event).
