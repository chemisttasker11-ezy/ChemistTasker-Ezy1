# GM15-47: cancellation consent readiness

Owner answers 202, 106 and 121 require the worker and the pharmacy to agree to the applicable cancellation terms before a qualifying booking. This is separate from the platform booking-fee refund: it does not change the worker compensation basis, timing bands, pharmacy booking fees, refunds, booking priority or deadlines.

## Implemented in the opt-in path

- The worker reviews the server's policy and the exact dates. The opt-in action says “Accept offer” and explains the pharmacy still has to confirm the booking. A revised-date proposal requires a fresh decision; accepting the old dates is not evidence for the new selection.
- An authorized pharmacy manager reviews the same policy before a new Card, Pills or eligible fee-waived confirmation. The decision is tied to the exact accepted offers, dates and confirmation method. A missing, stale or malformed review cannot silently confirm a booking.
- The default is off, with no new review request or change to ordinary authorization when off. Internal roster and direct-staff workflows are not opted in. Existing issued attempts and settled receipts use their established recovery and display rules. There is no backfill or inferred consent.
- Apply the additive shifts migration 0010 only after its declared dependencies, including client_profile 0120. Keep the historical records intact. This candidate does not add an environment-variable switch or authorize activation.

## Before any activation

1. Agree how an already accepted offer with **no issued checkout** will obtain fresh confirmation from the worker. Recommendation: show the exact existing dates and current policy to the worker, then let the manager agree, without extending deadlines or changing rates. Do not use an approval timestamp, a prior advisory table or an existing booking as a substitute for consent. This recommendation is not an approved cutover.
2. Verify modern and legacy offers, normal and revised dates, Card, Pills and fee-waived bookings, and retries with isolated synthetic identities. Confirm worker evidence is not exposed on unrelated accounts or manager list rows. Check both current clients with an accepted-offer list loaded before the server requires review, then obtain a fresh exact review without an automatic second booking request. Check older clients, rollout compatibility and how someone with a stale app can resume.
3. Decide deployment and recovery procedures separately. Keep existing in-flight attempts and paid bookings reconcilable. Do not drop consent records, reinterpret a prior agreement, cancel an ambiguous provider request or unfreeze offers as a rollback shortcut.

Mounted tests do not replace rendered and installed acceptance. No production, staging or provider action is authorized by this note.

## Local engineering evidence

The integrated disposable PostgreSQL suite passed 105/105 with no skips and no migration drift. Independent source reviewers checked shared transport, both tender recovery paths and private evidence projection. A normally finalized synthetic booking preserved the stored offer and its audit receipt without copying private proof into its assignment or either invoice source. Focused shared-core tests passed 82/82, combined mounted Web and Expo 268/268, and a hermetic Chromium run passed 16/16, including fresh exact worker consent at 390px and existing booking, History and cancellation controls. The corrected worker dialog was visually inspected. Vite production build and both client typechecks passed. This is focused evidence, not whole-product rendered, installed, hosted final-source or external-provider acceptance.
