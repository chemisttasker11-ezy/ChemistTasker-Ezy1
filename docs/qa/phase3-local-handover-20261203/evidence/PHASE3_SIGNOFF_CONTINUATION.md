# Phase 3 sign-off continuation

> Historical checkpoint. The cumulative [publication handover](../README.md) records later results and current dispositions.

The next local checkpoint fixes the posting draft loss and the QA fixtures, and adds applicant-notice privacy evidence. [Current draft and QA checkpoint](PHASE3_DRAFT_AND_QA_FOLLOWUP.md)

The local web/backend candidate is `bdf839519b74ccca2a1592b7e3171de258139022` on `local/phase3-m14-occurrence-link`. Published branch evidence was inspected separately at `ae7c51753e19c6a54a7ac633fa17ea669a24bc44`. These are separate trees. The candidate remains local.

## What passed on the local candidate

| Check | Result |
| --- | --- |
| Authenticated Docker browser | `npm run test:e2e:authenticated` passed 3 of 3, with 0 failed and 0 skipped. The container used cached dependencies and bind-mounted the candidate application source read-only. The owner, delegated manager, and exact invoice journeys ran on the disposable stack. Runner log |
| GM-12-Q08 applicant order | 1 exact backend test passed and 1 Vite browser case passed. The API ordered the oldest interests first on two pages with a stable tie-breaker. The browser rendered the same order across the page boundary. [API](bdf83951-answer-applicant-queue.log) · [Browser](bdf83951-answer-applicant-browser.log) |
| GM25-Q13 web text scaling | 8 of 8 cases passed. Post Shift, worker Shift Detail and offer consent, and owner Shift Centre rendered at 1.6× in Chromium at 390px and 1440px, with no document overflow and a reachable primary action. The worker could read the offer’s cancellation table and check consent. Native OS text scaling needs installed evidence. Measurements · Phone worker offer |
| Expanded backend answer slice | 202 executed or selected, 198 passed, 0 failed, 4 SQLite skips for PostgreSQL row locks. The suite exercised withdrawal/reopen notifications, booking notes, calendar privacy, GPS authorization, profile QR, leave, public posting and pricing. [Named tests](bdf83951-answer-backend-continuation.log) |
| Expanded PostgreSQL answer slice | 124 passed, 0 failed, 0 skipped. The final Linux-container run covered the four SQLite skips, oldest-first API pagination, withdrawal versus booking, private draft and booking note races, profile QR authority, leave, price and recruitment races, and working-day calendar scope. It mounted the exact clean candidate and used a disposable private network. The first Docker attempt reported one mistyped test class; the corrected complete rerun passed. [Corrected exact commit run](bdf83951-answer-postgres-docker-rerun.log) |
| Previous exact local evidence | GM15-47 passed signed-in Vite card, Pills and fee-free, plus the PostgreSQL agreement and retry contracts. Windows appearance and local performance passed. The populated recovery comparison and all five expanded fixtures remain recorded. [Closeout](PHASE3_CLOSEOUT.md) |

## Expo and published source

The local candidate passed all 87 selected Expo/shared component tests. An additional unfiltered local script discovery produced 1,041 passes, 175 failures and 0 skips, including missing modules and outdated test mocks. It is an ad hoc diagnostic. [Focused local](bdf83951-expo-booking-focused.log) · [Broad local discovery](bdf83951-expo-continuation.log)

The remote branch does carry Expo changes for named posting patterns, iOS quote test targeting, and confirmed-shift recovery. On exact `ae7c5175`, all 63 selected TypeScript component cases and all 8 native workflow configuration cases passed, with 0 failures and 0 skips. The native configuration command used UTF-8 to read the selector literals. Hosted mobile lint passed. The installed native gate was skipped in the workflow checked. [Exact component and configuration checks](ae7c5175-expo-focused.log) · Latest hosted check index

GM15-47 still has a shared rollout dependency. The published `ae7c5175` source still sends only the old occurrence/quote arguments from Expo for Pills, card and fee-free. Its manager screen does not send the exact acknowledged policy version, and the published row 202 remains “Not yet verified”. Pairing that screen with the tested local enforcement triggers HTTP 400 `cancellation_acknowledgement_required` for new bookings with a frozen policy. [Remote source readback](ae7c5175-expo-remote-source.log) · [Local contract tests](bdf83951-backend-postgres.log)

## Remaining sign-off blockers

1. **GM01-Q08 loses an unsaved form.** Vite performed one expired refresh, displayed the expiry notice and restored the original scoped route after same-account login. The unsaved form's description was lost. The approved answer includes preserving unfinished form state. Next and native form resumption also need proof before the complete criterion can pass. Reproduction
2. **Full Isolated QA remains red on the clean local candidate.** Shared Core's 127 files passed. Vite's contract phase passed 587 and failed 35, with 0 skips. The run stopped before later phases. Three test loaders could not load the real TSX cancellation component and a route fixture lacked its `useLocation` hook. All four fixtures and their entry points have the same Git blobs at `ed856931` and `bdf83951`. A test-only overlay passes all 99 selected cases in a disposable copy. The clean candidate retains the original fixtures. [Repository gate log](bdf83951-full-isolated-docker.log) · [Baseline identity](bdf83951-full-fixture-baseline.log) · [Fixture-only proof](bdf83951-full-qa-fixture-overlay.log) · Patch
3. **The 379 answers lack criterion-level closure.** Every ordinal and ID is cross-checked. This pass updated 23 criterion dispositions and attached named local results to 20 rows. The local matrix still labels 220 rows “Source located, acceptance open” and 67 “Earlier source review, acceptance open”. The separately maintained published register at `ae7c5175` lists 128 original answers as “Not yet verified” and has other partly verified rows. Provider, installed device and hardware-only cases still need their relevant evidence. Row-by-row ledger · Named machine results
4. **One combined web/backend plus Expo SHA needs acceptance.** The existing Expo fixes are on a different tree and GM15-47's manager acknowledgement is still missing on the published Expo path. Exact installed Android/iOS evidence on an agreed combined candidate remains outstanding. Native workflow status
5. **OpenAPI validation remains red at the baseline.** Exact candidate versus verified predecessor generated byte-identical schema with 301 unique errors and 631 warnings. This is a validation hold if the release requires a green schema diagnostic. [Original closeout and baseline comparison](PHASE3_CLOSEOUT.md)

The five owner policy decisions remain in the handover for the separate owner review. Prior signed-in booking and recovery proof remains in the original closeout. [Handover](PHASE3_WEB_BACKEND_HANDOVER.md)
