# Package B engineering checkpoint — 29 November 2026

## Branch and exact source evidence
- Candidate: [PR #280](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/280), `grill/orchestra-package-b-candidate`. Package A ancestor `15eb9431a761e7afede22b40fcf5bbd4f92403a5` (#279); at `9b164e63ea8b227dbb6f5f1af6da2f3ad9342221`, 9 commits ahead, zero behind, 34 changed source/workflow files, mergeable draft. No protected merges, deploys, feature flag changes, historical deletion, or production access.
- This is partial implementation, not completion of any of the seven milestones. Test results apply only to their actual tested source; the documentation/targeted workflow commit adds no product acceptance evidence.

| Milestone | Exact commit and delivered scope | Classification |
|---|---|---|
| M5 | `e1c72b9a48a61a479b75a6114e55103c37e52860`, `796e718d6ce68d0a80f34f71f538fb2d466a3153`: canonical open posted occurrence guards; interest and pending payments no longer stop escalation; filled/expired/unpublished/private/moderated and roster guards; partial posted bookings retain escalation; lock and recheck; regressions. | IMPLEMENTED — CI PENDING (slice) |
| M6 | `9b164e63ea8b227dbb6f5f1af6da2f3ad9342221`: canonical integer-cent fee function and invalid day count rejection; existing M1 worker/day grouping retained, new unit tests. | IMPLEMENTED AND VERIFIED (2 isolated unit tests only); remainder not verified |
| M7 | `ee18baecfa98598ad8103ee6899b3e868782dc74`: frozen posted booking provenance and accepted assignment required for rating eligibility; actual overnight end; staff/unpaid/unknown rejected; public reliability source classifier for M8. | IMPLEMENTED — CI PENDING (slice) |
| M11 | `af7744eccfcdaf404193887b6573ead751fe7849`: cross-midnight/week coverage, unique workers, neighbouring occurrences only for coverage, retained leave assignments and payroll; targeted regression cases. | IMPLEMENTED — CI PENDING (slice) |
| M12 | `888c449acfc7e192bd22b1d0b77fd02ba2a80b8d`, `9b164e63ea8b227dbb6f5f1af6da2f3ad9342221`: launch anonymous projection and creation, author-only profile lookup, common contact text masking, one live listing gate, explicit 30-day expiry/renewal, additive nullable migration and authorization tests. | IMPLEMENTED — CI PENDING (slice) |
| M15 | `9b164e63ea8b227dbb6f5f1af6da2f3ad9342221`: common chat email masking for text writes, historical message reads, original body, room previews, identity, attachment filenames, WebSocket typing and message notifications; no destructive history migration. | IMPLEMENTED — CI PENDING (slice) |
| M18 | `9d2675197e6d5b8e3a4a6d4a5bf2b26b4d9f4e2e`: Calendar/Maps require current confirmed booking and same account before external handoff, deny offline/cancelled/changed-date/invalid responses; tests. | IMPLEMENTED — CI PENDING (slice); actual native acceptance required |

## Requirement-by-requirement remaining work
The list below means **NOT IMPLEMENTED or not yet traced/verified in this checkpoint**, not that the existing baseline necessarily has no implementation. Inspect and preserve working baseline behaviour; do not reimplement it. Complete original detailed owner-answer and area-research trace before modifying each remaining requirement.

### M5 Posting and audience
- Award/pharmacist minimum floor, pharmacy-local date/timezone/holiday, private drafts and amendment notices, six-month recurrence, copy history patterns, auto-publication settings: complete trace and implement missing pieces.
- Escalation trigger slice implemented; verify actual scheduler, locking, tiers, notifications for each newly eligible audience, 24h start and 48h unfilled owner notice, public posts, worker availability excluding other confirmed bookings, restricted/public share/sitemap links, B65 and owner/org-admin scope. No regional widening without owner approval.
- Test Vite, Next-owned, Expo parity and all states, including partial and reopened work.

### M6 Fees/invoices/subscriptions
- Decision 14: AUD 30 first day, 50 two days, +20 per later day; one worker per post, two workers separate. Existing M1 canonical checkout groups distinct dates by user in one payment selection. Pure fee contract verified locally; verify independent later checkouts, partial/repeated/reduced-date cases, server-side preview, pricing before posting, trial and remaining quota, idempotency under concurrency. Do not change settled historical amounts or charge twice.
- GST platform tax invoice, worker vs pharmacy invoice, four days after sending reminder, manual reminder with optional note, organisation invoice menu, seven-day subscription grace/warnings, website seat purchase, Pills reserve/consume/return, scope and all clients: trace existing baseline and implement missing pieces.
- Cancellation-payment invoice line without super depends on M8. Keep financial distinctions and canonical cancellation service; no invented duplicate refund flow.

### M7 Ratings/reliability
- Eligibility now needs completed posted occurrence, not unpaid offer, roster flag or mutable membership. Verify frozen amendment/date parsing, historical legacy compatibility, timezone and concurrent rating creation.
- First completed posted shift between a pair only; later asks would-work-again; review visibility, private block, appeal/incident statistics, rating and reliability UI, all personas: outstanding.
- M8 owns actual cancellation/dispute/incident evidence. Public source classifier available at ratings.policy.qualifies_public_reliability; no synthetic reliability incidents or historical rewrite.

### M11 Roster/cover/calendar
- Coverage calculation slice: preserve original assignments/payroll and cross-week coverage; verify real PG regression. The roster flag is not itself proof of internal origin: accepted outside bookings can appear in roster display. Outside cover must preserve posted booking provenance.
- Planning, agreement and contracted-hour limits, day/week views, copy/publish/unpublish, overlap and break rules, publication permission, explicit leave manager disposition, internal staff swaps/coverage versus R06 outside posted cover, offer/time/fee and cancellation boundaries, own-team notifications, client calendar scope and accessibility: complete trace/implementation. M16 device calendar remains separate.

### M12 Talent/availability
- Anonymous listing/owner renew slice: verify public/feed/QR/detail/lookup/create/update/renew, receipt races and exact migration graph; legacy duplicates are not deleted; no implicit renew by editing. Confirm expiry boundary and masked profile/phone/email/link behaviour, search/filter restrictions.
- Add 30-day renewal reminder, one-tap client renewal, clear expiry states; verify owner/admin/manager server roster authority, filters for distance/pay/dates, exclusion of already booked users, independent undated availability two-month confirmation plus seven-day expiry, staff favourites/listing bookmarks, privacy including cached/deep-link/notification routes, Vite/Next/Expo parity and low-risk writer warnings.
- Do not create a second booking engine; use canonical M1.

### M15 Chat/hubs
- Email masking slice committed: test REST, WebSocket payloads, push/notification previews and filenames. Already-persisted notification records are not rewritten. Contact exception for connected Explorer CV requires separate authorized scope; preserve legitimate team communications.
- **Priority security gap**: current DM creation can create an inactive CONTACT membership for arbitrary user; implement own-team/favourite and canonical M1 confirmed booking authorization, not interest/offer, booking chat expires 7 days after last booked occurrence, read-only history, participant verification and server-side checks for every REST/WS mutation, revoked access, suspended registration exception for team, admin-only group creation, report/block/mute, admin moderation, all emoji, quarantine/scan-result and attachment security, hub poster/visibility, three approved Expo fixes and public-hub browser. M14 notification authority remains canonical.
- Existing file validation does not prove malware scan. Do not enable unverified uploads or provision staging infrastructure without authorization.

### M18 Phone-only
- Live Calendar/Maps verification implemented; device proof still required.
- 14-day saved shifts with reliable expiry and logout cleanup, private invitation expiry/logout cleanup, cache ownership and in-flight account switch race guards, approved offline queue for notes/availability/authorized clock-in location, replay/idempotency/feedback, deny offline applications/offers/payments/booking decisions, all 10 UI states. Preserve M2 session and secure-storage contracts.

## Inherited Package A regression work
- `af7744e`: replace truncated JSX regex in useCounterOffers replay regression with AST and missing-guard coverage.
- `b5c1af7`: add B to existing PG triage exact-head workflow.
- `5818d5587532c4aa2b9f3f525a5eab8719dd49bd`: Vite VM fixture missing Event, ManagerWorkerPins, AwaitingBookingReview, TalentOfferDialog and reCAPTCHA mocks, actual root route selection and test-only environment handling. No real auth assertion weakened. Must verify hosted results.
- #279 exact-head seven workflow passes recorded in CI register; Shared Core Consolidation cancelled, and earlier Vite/mobile fixture failures require B-head verification. Native/full gates skipped, not pass. Preserve previous local acceptance obligations.

## Actual tests
- Isolated local Python unit run: source and test files copied verbatim, git hash-object matched checkout_prices.py `372fe9b4bfb2b2be1c6ca3a5cefef6efac2fcd68` and test_locum_fee_schedule.py `ce23894e021e5de5eb2ae011971f89f67265fb82`; `python -m unittest -v billing.test_locum_fee_schedule` 2 tests OK (four valid day cases and six invalid inputs). This is not integrated Django/payment verification.
- Hosted B-head CI pending except security pass at checkpoint; intermediate heads superseded. New exact-head targeted CI steps cover ratings/chat/talent/M5/M6/M11 and native regression. Do not claim pending tests pass.
- No full authenticated local checkout, PostgreSQL/browser/device tests or independent subagents executed in this session. CI and external gates are explicitly outstanding.

**Engineering acceptance:** not complete. Continue Package B on #280, inspect its exact latest run IDs and failures; correct and verify all remaining requirements above. Do not start C until B and outstanding A gates meet the owner definition of done.
