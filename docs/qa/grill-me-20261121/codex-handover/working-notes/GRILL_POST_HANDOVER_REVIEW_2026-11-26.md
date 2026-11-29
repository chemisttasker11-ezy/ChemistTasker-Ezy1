# Grill Me post-handover review

26 November 2026, Brisbane. Review scope is the work after the 24 November Codex handover, through local integration commit `a0b8d01e97fda9e4ceae55727d127a28692c5328`. I compared the saved handovers, branch tips, integration diff, gate artifacts and connected runtime code. This was a review of the changed workstreams with targeted source and test checks.

The owner accepted the browser fallback in finding 1 and deferred the legacy rate case in finding 5 for a fresh-data launch. The other three fixes and their verification are recorded in the [updated Claude checkpoint](GRILL_REVIEW_FIX_SESSIONS_2026-11-24.md#owner-decisions-and-fixes-26-nov-2026).

## Verdict

Keep the integration local. Claude joined all 15 build branches into one clean candidate in `C:/dev/worktrees/ct-pool-6`. The working `main` and its recorded remote-tracking tip are both still at `1f00f6b4`. The integration has 57 commits above that base and is present only on the local integration ref. I found no later local Grill Me commits or separate release-slice branches.

## What Claude completed

| Workstream | Status at the reviewed commit |
| --- | --- |
| Handover and integration | Moved the 28-answer work to `build/grill-gm03-05-answers`, applied all seven review patches, integrated all build tips and moved membership removal into a service. Migration `0093` now follows `0092`. |
| Booking and payment | Fixed the reported PostgreSQL booking lock inversions and made roster edits retry when a booking holds the worker. Pending payment holds survive invite expiry. The signed completion time decides whether an offer can still be booked. Late payments go to reconciliation. |
| GM-01 | Repaired the auth test loader, carried the sign-out queue into the sign-in paths and added backend/shared-core 2FA and session tooling. See findings 1–2 before releasing the slice. |
| GM-02 | Destination-pharmacy ABN checks, indemnity file preservation, and the group booking credentials notice survived integration. The full retention record, offer readiness screen and certain onboarding flows remain open. See finding 3 for the exception's current scope. |
| GM-03/04/05 | Preserved the address snapshot, booked-worker links, marketplace review, booking-source record, scoped shift notices and the seven-day first-password invitation. Removed the new membership workflow logic from the view. The four owner discussion items are still open. |
| Launch and kiosk | The public gateway sends kiosk and notice pages to Vite. Next handles the development handoff. Anonymous listing and pharmacy masking work are on the candidate. The kiosk secret scrub is a data migration and remains a release approval item. |

## Findings before release

1. **Browser sign-in can still discard the queued revocation.** The fallback used when both Web Locks and IndexedDB are unavailable skips the logout request, submits sign-in and deletes the old queue after success. This is different from the owner's confirmed behaviour. The unit test explicitly expects it. Keep a durable revocation pending until it succeeds, using safe cross-tab coordination or server-side support. [Browser lock](C:/dev/worktrees/ct-pool-6/shared-core/src/domains/auth/browserSession.ts:35) · [Queue fallback](C:/dev/worktrees/ct-pool-6/shared-core/src/domains/auth/logoutQueue.ts:54) · [Test](C:/dev/worktrees/ct-pool-6/frontend_mobile/scripts/gm01-auth-clients.test.cjs:182)

2. **The two-factor setup APIs are already live in the candidate.** A signed-in eligible owner or organisation user can enable a factor through the API. The next sign-in can return a challenge, while the current web, Next and Expo login screens have no challenge flow. The morning report says to keep this off, but the code has no rollout gate on setup. Disable fresh enrolment at the server until challenge handling is ready in the supported clients. [Setup eligibility and confirmation](C:/dev/worktrees/ct-pool-6/backend/users/two_factor.py:117) · [Sign-in challenge](C:/dev/worktrees/ct-pool-6/backend/users/sign_in.py:42) · [Web sign-in](C:/dev/worktrees/ct-pool-6/frontend_web/src/pages/login.tsx:59)

3. **The group credential exception checks the shift label and skips checking whether the worker belongs to the group.** Manager sending looks up the candidate and checks role. The credential check converts a refusal to a warning whenever the shift is labelled chain or organisation. The recipient's offer acceptance can then use that warning path without a current group relationship. The app's ordinary community listing does have a membership boundary. Use the actual approved worker relationship for the exception so it stays within the owner’s group scope. The decision about suspended or rejected workers inside a genuine group and the public own-staff decision are separately open. [Manager candidate lookup](C:/dev/worktrees/ct-pool-6/backend/shifts/base.py:335) · [Group check](C:/dev/worktrees/ct-pool-6/backend/onboarding/verification/state.py:250) · [Worker acceptance](C:/dev/worktrees/ct-pool-6/backend/shifts/offers.py:341)

4. **A pharmacy edit can change the time zone of an existing booking.** A booked address keeps its old state and postcode, but confirmed occurrences use the pharmacy's current time zone. An interstate edit on a pharmacy whose zone is derived from its state can leave the old address attached to a start time interpreted in the new zone. Save the booked zone with the site and use it when calculating and projecting confirmed occurrences. [Site snapshot](C:/dev/worktrees/ct-pool-6/backend/shifts/pharmacy_changes.py:20) · [Confirmed occurrence](C:/dev/worktrees/ct-pool-6/backend/shifts/serialization/projections.py:85)

5. **A stored zero rate can still mask a pricing failure.** Finalisation replaces the pricing error with metadata from a stored agreed or offered rate whenever that rate exists. A legacy outside offer with a stored zero can therefore still create a zero-dollar assignment even if pricing failed. Verify that an override is a valid rate for the settlement type, and keep intentional timesheet-only zero. [Accepted terms rate](C:/dev/worktrees/ct-pool-6/backend/shifts/engagement.py:321) · [Finalisation guard](C:/dev/worktrees/ct-pool-6/backend/shifts/finalize.py:131)

## Verification and open gates

- I re-ran the web and mobile auth contract scripts on an exact source copy. All 49 tests passed. The three architecture audits passed, and a production configuration check confirmed direct Vite routing in both gateway configs.
- I independently compared the five saved PostgreSQL shard logs. They cover 2,796 tests on the candidate and 2,685 on the baseline. The same 27 test identities fail. This means zero new failures in those logs.
- The saved final migration run shows no drift. The saved final OpenAPI snapshot matches the earlier integration output. The parsed API replay is identical between the earlier and final integration runs. Compared with the baseline, it has 112 additions, 25 changes and zero removals. The migration replay on the disposable copy is historical evidence from Claude’s gate.
- The frontend driver's combined log contained separate build failures. Vite received YAML environment lines as command arguments. I reran Vite in the exact source copy with those variables set correctly and the build passed. Next has a separately saved successful retry. The Next build logged an advisory reminder without identifying an advisory in the saved output.
- Signed-in browser E2E on the final integration, the live payment and deployed-routing checks, device acceptance, CodeQL, the backend dependency audit and the Rust kiosk tests remain unverified. No test database, Docker stack, source branches or remote was changed during this review.
- The 19 decisions remain in [Claude’s open calls](GRILL_OPEN_CALLS_2026-11-24.md). Task L, BL-15, the remaining GM-02 setup/upgrade work, and the GM-15 incident ladder remain dependency work. The 28-answer ledger still holds GM-05 Q-07 and Q-11, GM-03 Q07 and GM-04 Q02 for discussion.

Source checkpoints [Codex handover](GRILL_CODEX_SESSION_HANDOVER_2026-11-24.md) · [Claude sessions and gates](GRILL_REVIEW_FIX_SESSIONS_2026-11-24.md) · [Morning report](GRILL_MORNING_REPORT_2026-11-25.md).
