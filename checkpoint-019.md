tree cf9149bb7c003d21e82ceddaf0b61970b73943e3
base 3a20cda85026d9940505b4589e3ba1231c405126
patch_from 6a067577de7f3219511a03d502b447074318e73f
commit b5f60ecd6f40321664bee0034b1d6320019b4546
recovery: apply checkpoint-012.patch to the exact Phase 3 base, then apply this cumulative delta from 6a067577 unless this checkpoint specifies another patch base. All listed patches are in this workflow-free backup. Compare the exact product tree below.
# ChemistTasker Phase 4 local polish closeout
Engineering disposition: local scoped polish and regression verification complete for this candidate; HOLD release/installed acceptance. Phase 3 remains separate. Product SHA b5f60ecd6f40321664bee0034b1d6320019b4546; the only delta from 246ef2723faf9ba404c51eee80b5d565a91084bc is the passing browser regression fixture. Exact immutable Phase 3 starting point 3a20cda85026d9940505b4589e3ba1231c405126. This workflow-free backup contains checkpoint-012.patch (base through 6a067577) and checkpoint-019.patch (6a067577 through final); apply both to recreate the source tree at the top. No intermediate app ref or CI was published.

## User-facing changes and journey evidence
- J01 registration/verification and invites: same-link retry after inconclusive invitation reads; terminal invites offer appropriate exits; public role signup handoff separately validated. Existing workspace switches, pending AHPRA and response flows exercised in synthetic browsers. No live registrations or invites.
- J02 pharmacy and organisation setup: contextual retry of existing scoped reads, not invite submission; owner onboarding, add pharmacy and organisation options each proved through actual browser routes. Expo mounted invite parity.
- J03 posting/drafts: availability can be checked again without saving, quoting or charging; owner-only, pharmacy-specific draft restore (including wrong account and changed access) proved in browser and mounted coverage. Other planned posting/purchase combinations remain outside final narrow cohort.
- J04 search and shifts: direct Availability and Notification settings from genuine empty boards only; failure gets Retry, filters do not show misleading empty guidance. Chromium and mounted Expo, earlier scoped axe light and dark checks.
- J05 booking/availability/payment: independently scoped synthetic original-date pending-reduction, exact proof separation, and retained uncertain/paid receipts. No live providers.
- J06 roster/cover: read-only Refresh assignments, latest site/week and no stale duplicate cover writes; acceptable input corrections stay editable. Browser and mounted both clients; prior leave/roster proofs.
- J07 attendance: stale timesheet can refresh without write/recalculation; manager must review times and re-confirm. Prior exact time/DST/QR checks are scoped, not signed or installed-device proof.
- J08 finance/history: verified older invoice stays read-only, download targets displayed version, Back during loading leaves next invoice current; Expo no-result filters can reset. Booking-history and normal/super payment UI fixtures checked; no money moved.
- J09 cancellations/no-show: search clears in place; malformed Expo link has safe route; worker withdrawal, permission change and one explicit no-show reporting flow checked. No actual cancellation or payment.
- J10 Talent: transient read, actual emptiness, filtered and unavailable references have distinct recoveries. Verified real standalone Next and mounted Next/Vite.
- J11 marketplace: Expo separates loading, request error, empty catalogue and filtered zero; retries same read and gives clear filters. Scoped 40 Expo and 43 related Next marketplace checks; no real transactions.
- J12 comms/calendar/alerts: empty chat filter clears or returns to all; timed chat reopening and draft-send recovery, selected pharmacy calendar and history retry, and malformed preferences confirmed in synthetic clients. No real notifications or push.
- J13 account: ambiguous request now checks status without repeating an account action; a real booking-block conflict immediately offers Review cancellations. Legal consent tests use synthetic no-write access. Hardware-backed behavior is unverified.
- J14 Support/admin: safe same-case review action after validation errors, payments queue preserves selected history page through detail and conflict, no automatic write. 22 authenticated synthetic Django route tests passed; additional case on freshly migrated synthetic SQLite.
- J15 public landing: selected workspace CTA is stable and routes to the intended owner/Explorer signup or manager invite guidance. Phone-width standalone Next browser checked also Terms/Privacy and no registration completed.

## Final verification
- Vite production build on 246ef272, with 23/23 scoped phone-width Chromium journeys. One final browser regression added and passed at b5f60ecd against the byte-identical built app: total 24 Vite journeys.
- Standalone Next production build and three additional 390px Chromium journeys passed on the identical Next application inputs (a7c79e5e build; subsequent changed paths are Vite/Expo account/finance and test files, not used by the public Next server). Total 27 scoped browser journeys across the two apps. Vite and Expo TypeScript both pass using the current Shared Core types. Next production build includes its TypeScript check.
- Exact final client product: 155 Expo/related mounted checks, 81 Web/cross-client mounted checks. Full Shared Core: 1232/1232 (source unchanged since the full run). Django 22/22 scoped Support/reconciliation checks including the final eligible fixture.
- Independent senior source review found two material usability/correctness edges (late archived invoice result, and definite 409 obligations recovery); both were fixed, re-reviewed and checked. Independent review was scoped to those high-risk flows and Support, not a blanket sign-off on every release behavior.
- Synthetic only. No production/staging, live provider requests, device installations, merge, deployment or Phase 3 writes. Nothing here establishes full platform acceptance or all actor/state permutations.

## Remaining acceptance, not part of a cloud local proof
Installed Android and iOS on approved runners, signed Windows/kiosk evidence, isolated full-stack acceptance for selected real provider-bound journeys using sandbox/test accounts, and final broader review on the accepted integrated base. Keep release actions behind existing approvals. Phase 3 PR #287 and the local Codex closeout remain untouched by this task; reconcile any later approved Phase 3 changes independently before release.
