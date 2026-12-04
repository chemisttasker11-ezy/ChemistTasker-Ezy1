# ChemistTasker Grill Me handover for Claude

24 November 2026, Brisbane. This handover covers the PR answer reconciliation, the implementation of the next 28 answers, and the owner's follow-ups from the code review.

## Working state

- The canonical repository is `chemisttasker-ezy-main` with local `main` and recorded `origin/main` at `1f00f6b4c8e9f9d85f94110741211998b38c7465`. Its remote is `https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1.git`. The working tree holds the 28-answer implementation plus the Next/Vite routing and baseline pricing changes. It is intentionally uncommitted.
- The earlier Claude implementation branches are still separate. Their review fixes were prepared in exact-commit copies under `playground/grill-review-fixes-20261124/source/`. The adjacent `.patch` files are intended for the branch tips below. Apply or reconcile them from the corresponding repository root with `git apply --check` first. The copies and test fixtures are disposable. The review patches and prior logs are local.
- No commits, pushes, merges, deployments, real payment calls or development database migrations were performed in this session. The older untracked PR248–249 mobile review document was present before the build.

## Source records and owner answers

- Read the [original Claude side-session notes](<<owner-home>/AppData/Roaming/Claude/side-session-notes>), [Claude build checkpoint](GRILL_BUILD_HANDOVER_2026-11-24.md), and [GM-02 checkpoint](GM02_HANDOVER_2026-11-24.md) together. This handover carries later owner decisions where those records differ.
- [Grill Me PR #267](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/267) was a draft at `f0389924b262baf32a4d4814811a2c9e29a35e26` when inspected. All 66 pasted entries matched one card by area and question. All 22 lettered answers matched the labels in the questionnaire. The PR discussion contained two audit updates.
- The first 38 entries were recorded across `grill-answers-launch` (`2f133bce`, four), `grill-answers-gm01` (`dcf2a29c`, 17) and `grill-answers-gm02` (`af6ace73`, 17). The other 28 were added with their complete owner text to the [consolidated local ledger](../chemisttasker-ezy-main/docs/qa/grill-me-20261121/OWNER_DECISION_LEDGER.md). Export and ledger quotes matched verbatim for 28 of 28. The PR HTML and GitHub state were left at the inspected revision.
- GM-05 added 13 answers (Q-05, Q-06, Q-07, Q-08, Q-09, Q-11, Q-18, Q-19, OD-03 through OD-06, W01). GM-03 added seven (Q06–Q12). GM-04 added eight (Q02, Q05–Q11). GM-05 Q-07 and Q-11, GM-03 Q07 and GM-04 Q02 remain open for owner discussion.
- Preserve the later Expo exception to the two-hour browser session, the overseas-only Explorer photo-ID exception, and the two-month post-trial shift-date window and payment exemption. The PR export does not contain every follow-up. GM01 Q15 and Q19 used unrelated BL-13/BL-17 references in the earlier ledger, so use the question text when tracing work.

## Owner confirmations during the review

- Kiosk and PIN notices take the user to Vite. Next must not serve the kiosk experience.
- The exception to credential checks at offer-send time covers group and chain offers only. Public and pharmacy-private sends keep their gates. Acceptance continues to use BL-01, including its own-pharmacy employee exemption.
- Browser sign-in waits until pending server sign-out has succeeded.

## Earlier Claude branches reviewed

| Area | Exact reviewed commit or stack | Review note |
| --- | --- | --- |
| Launch | B62/B65 `7e74f9a4`, B64 `1fadd9fe`, BL-08 `f8e5d8dc`, BL-13 `c6b5bc10` | Anonymous post and pharmacy access tightening and this round's attendance notice patch. B63 was open. B64 includes the secret-scrub data migration. |
| Booking H, I, J, K | `b191e569`, `a9d3b67e`, `dc776d84`, `7e2475f2` respectively | Credentials, payment deadline and expiry, worker overlap, pricing. Task L for cover/swap consent was absent. |
| GM-01 backend | `c1438695` → `eb1777bf` → `6c2f4932` | Browser/device auth and phone-change stack. |
| GM-01 clients | `9ab17cbd` | Vite, Next and Expo auth updates. Use the auth patch below. |
| GM-02 | AHPRA `98c99b30`, ID `22462c0d`, indemnity `7c50fbd7`, ABN `3cb32bf6` | ID and indemnity already follow I's 0090. GM-02 work on BL-GM02-1/2/4/10 remained. The production AHPRA source was unverified. |

Original review ran the three architecture/import/cutover audits across eight topical worktrees. The recorded targeted results included 39 client tests, 30 auth checks, ten ID/indemnity tests, five rate cases and the BL-12 boundary gate. The historical GM-02 SQLite run matched the baseline failure and error identities. Booking checks had existing load flakes, and J's corrected tip passed after the first import failure.

## Local implementation of the 28 answers

- **GM-05.** Direct invitations have a seven-day deadline, pending withdrawal, reissue, an expired-link application path and member activation after the invited user sets the first password. Previously approved applications keep their established activation. Web and Expo reuse the membership application form. Four invitation emails render the fallback. Invited paid staff can appear in draft rosters, with publication held until acceptance and terms refreshed at publication. Removing a member with bookings requires an explicit decision to keep those bookings, with eligible roster changes available beforehand. Paid outside cancellation/replacement still depends on BL-15 and BL-06.
- **GM-03.** Web gained the skip/reminder journey. Pharmacy managers can preview future booked dates before editing the pharmacy on web and Expo. Existing booking site data is captured before an address edit, booked workers get notice and agreed times/rates are preserved. The booked-worker documents path is permission-scoped to the upcoming confirmed assignment and can be shared from web or Expo. Marketplace admins can record named review, refusal or revocation and notify the pharmacy owner. The two-business-day target remains an operational SLA. Existing claim accept/reject and payroll-off behavior was checked.
- **GM-04.** Edit, regulatory cancellation and approved cover/release notifications target affected parties and saved followers. Confirmed terms store the staff/favourite/chain/organisation/public source and new AHPRA cancellations use it. The verified-only incident ladder awaits GM-15's incident recorder and ban evaluator. Existing scoped group visibility, configured rate/rule behavior and chain/organisation favourites notices were checked.
- **Schema.** New additive migrations `client_profile/0093_membership_direct_invited_at` and `0094_pharmacy_marketplace_review` were exercised in SQLite. The 0093 dependency currently targets 0089 on the local baseline. Repoint 0093 to the integrated pre-existing 0092 when joining the I and GM-02 stack, keep 0094 after 0093, and rerun migration drift and replay.
- **Verification before this review-fix round.** SQLite ran 199 tests with seven skips, and a separate focused run passed 42. Migration drift and all three architecture audits passed. The fresh shared-core declaration build and strict web typecheck passed, and 18 changed TS files parsed. Expo's local install used SDK 54 and the SDK 58 overlay still hit dependency and app-wide type errors. Full Expo typecheck and device acceptance remain open. Logs are `grill-new-answers-final-backend-20261124.log`, `grill-new-answers-focused-20261124.log`, `grill-new-answers-web-source-20261124.log` and `grill-new-answers-expo-sdk58-20261124.log`.

## Review fixes for Claude to compare

| Finding | Local delivery | Behavior |
| --- | --- | --- |
| 1. ABN check on edit | [abn.patch](grill-review-fixes-20261124/abn.patch) on `3cb32bf6` | Validate the resulting visibility using the destination pharmacy under the shift lock. Preserve edits that resubmit the unchanged visibility on a legacy public shift. Verify the refused and permitted move paths. |
| 2. Pricing fallback | Local `shifts/finalize.py` and [booking.patch](grill-review-fixes-20261124/booking.patch) on J `dc776d84` | Refuse an effective pricing error before assignment creation. Preserve an independently agreed offer rate and valid timesheet-only zero. J includes focused regressions. |
| 3. Reservation and deadline | [booking.patch](grill-review-fixes-20261124/booking.patch) on J and [payment.patch](grill-review-fixes-20261124/payment.patch) on I `a9d3b67e` | Worker overlap treats accepted-awaiting-payment as held until its state transitions, even after the old invite expires. A late paid card checkout records payment for refund/reconciliation, releases that expired offer to its original audience and creates no assignment for it. A timely signed completion delivered after the deadline can book. The check uses Stripe event creation time as the completion signal, at second precision, with its existing paid checkout event handling. No automatic refund was added. [Stripe Event object](https://docs.stripe.com/api/events/object) |
| 4. Offer gate | [offers.patch](grill-review-fixes-20261124/offers.patch) on H `b191e569` | Ordinary manager sends at owner-chain and organisation scope can proceed before worker verification. The service rechecks that group scope under the shift lock. Private dedicated offers remain pharmacy-scoped and gated. Worker acceptance, interest, counters and finalization keep the existing rules. Readiness/upgrade UI and the remaining GM-02 checks still belong to BL-GM02-10. |
| 5. Kiosk routing | Local Next plus both Nginx configs and [kiosk-routing.patch](grill-review-fixes-20261124/kiosk-routing.patch) on B64 `1fadd9fe` | The deployed gateway sends the three kiosk URLs directly to Vite on the same public origin. Local Next only redirects to the configured Vite origin. Protected notice URLs retain their query through sign-in. Existing backend code and Expo remain on B64. |
| 6. Indemnity | [indemnity.patch](grill-review-fixes-20261124/indemnity.patch) on `7c50fbd7` | Replacing the certificate keeps the previous private file even if the save fails. The patch prevents deletion. It leaves the full seven-year record/index and disposal workflow for the confirmed retention policy. |
| 7. Browser logout | [auth.patch](grill-review-fixes-20261124/auth.patch) on `9ab17cbd` | Vite and Next keep the queue and wait to request a new session until sign-out finishes. Both password and email-code flows use the same guard because email-code verification also issues a browser session. The forms show the sign-out message while revocation is pending. Native logout keeps its existing path. |

## Verification of the review fixes

- All seven patches passed `git apply --check` against the corresponding exact base and reproduced the edited files.
- Focused SQLite suites passed 112 tests across destination ABN (6), booking overlap and pricing (27), payment (51), offers (19), indemnity (4), and the baseline pricing and pharmacy-edit suite (5). The logs are in `playground/grill-review-fixes-20261124/`. The payment tests include a late paid event before the expiry job and a timely completion delivered late.
- The browser auth and return-path scripts passed 46 tests, including a queued logout followed by password or email-code sign-in. The architecture, shared-core and API v1 audits passed. The shared-core audit used `1f00f6b4` explicitly for the baseline.
- In local Chrome, both synthetic notifications were clicked in the actual B64 Vite dashboard. Each opened its Vite page and fetched the expected synthetic code. Both direct Next links also reached the correct Vite pages with the query intact. See [the browser click log](grill-review-fixes-20261124/kiosk-browser-clicks.log). A separate production-config check verified that Next does not proxy those pages and both Nginx configs send them to Vite. This round did not run deployed ingress, live Stripe, PostgreSQL concurrency or device acceptance.

## Integration points to review

- The patches use the base commits above. Apply at those tips or port the small changes into their descendants. The live checkout price guard and J's patch are the same intent, so choose the J version when merging that function and preserve this session's `booking_site` snapshot. I's patch sends `payment_completed_at` through J's `before_fulfillment` signal. Keep H's credential check and J's lock order together. Preserve the earlier conflict notes for H/J in `shifts/finalize.py` and I/J in the shift action tests.
- The GM-01 client stack touches shared-core `api.ts` and `browserOperations.ts`, as do other local changes. Keep the approved auth behavior and the membership and pharmacy API exports. Reconcile Next's shared sign-in destination helper with GM-01 so both kiosk notice URLs survive local authentication.
- B64's notice code migration removes secrets from existing notification rows. A backup and explicit owner go-ahead are required before a real migration. Do the same for any real ID file cleanup from GM-02.
- Treat older pending-payment offers as held until their durable state releases. Verify PostgreSQL worker/shift/Stripe lock ordering, late provider completion, replay, and concurrent reservations on the integrated candidate. Review paid attempts whose provider response remains unknown before changing any expiry job.
- Complete Task L and BL-15, GM-02 readiness and verification work, the verified-only incident ladder, retention records and the open owner decisions using the ledger. The proposed start of the seven-year non-ID retention clock came from the earlier orchestrator handover. Refresh the exact-commit API/schema/migration/Celery and normal release gates before anything leaves this machine.
