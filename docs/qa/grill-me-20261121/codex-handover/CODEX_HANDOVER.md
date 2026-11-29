# Grill Me: handover to the online Codex agent

29 November 2026, Brisbane. Written by Claude (packaging session) for the online Codex agent that now takes over the whole Grill Me build. This document stands on its own. Appendices A-D copy the concept rules, all 70 decisions, every milestone's change list and the open questions verbatim from the final plan (`plan/GRILL_FINAL_PLAN_2026-11-26.md`), so you don't need any local file to start.

Local paths below (`C:\dev\...`, `<owner-home>\...`, `playground\...`) are on the owner's Windows machine; they are given so you can ask the owner for a file or a local check.

## 1. Where things are

| What | Where |
|---|---|
| Canonical repository | `chemisttasker11-ezy/ChemistTasker-Ezy1` (never the older fork) |
| `main` | `1f00f6b4`. Nothing merges into `main` or deploys without the owner. |
| Integration base | `integration/grill-20261124` at `7dd48c6b` = PR #270 (open, not merged): the 15 Grill Me build branches, the review fixes and the 27 Nov corrections. |
| This branch | `grill/codex-handover-20261129`, stacked on PR #270, holding the four candidate commits and this folder. |
| M14 alerts foundation | commit `Grill M14: alerts foundation candidate` (finished) |
| M1 posted booking | commits `Grill M1: posted booking candidate` + `Grill M1: broad PostgreSQL fixes` (backend green; web findings and Expo review open) |
| M2 sign-in first slice | commit `Grill M2: sign-in first slice candidate` (finished; native Expo evidence pending) |
| M3 PIN and kiosk first slice | commit `Grill M3: PIN and kiosk first slice candidate` (finished; native Android capture pending) |
| Status per milestone | `milestones/M1_STATUS.md`, `M14_STATUS.md`, `M2_STATUS.md`, `M3_STATUS.md` (+ `M14_FINDINGS_FOR_M1.md`, `M14_REMINDER_SLICE.md`, `M2_HANDOVER_2026-11-29.md`, `M2_TWO_FACTOR_ROLLOUT.md`) |
| Owner answers | `research/answers-all-379.txt`; area write-ups `research/areas/GM-*.md` |
| Owner decision ledger and backlog | `docs/qa/grill-me-20261121/OWNER_DECISION_LEDGER.md` (binding; integration version), `ENGINEERING_BACKLOG.md`, `POST_GRILL_LIST.md`, plus the PR #267 question docs and `areas/`, merged from the local answer branches `grill-answers-launch`, `-gm01`, `-gm02` (docs only, no code) |

The four candidates were built as separate source copies of `7dd48c6b` and are committed one after another (m14, m1, m2, m3). They had **not** been tested together before this branch; section 5 lists what was run on the combined tree.

## 2. The rules that always apply

1. **The four distinctions** (Appendix A). Every rule names which kind it covers: who does the shift (own staff, favourite or public locum, Explorer), **internal roster shifts versus posted shifts**, invoices versus timesheets, direct invite versus generated link. At every booking step (apply, send, accept, checkout, finalise) say whether it is roster or posted.
2. **Business rules live in domain service modules**, never in views or serializers. Views parse input, call a service and shape the response. Nothing imports another module's private `_name` helpers or cache keys.
3. **Clients use shared-core operations** (`@chemisttasker/shared-core`), never their own API calls. Run `node scripts/audit-shared-core-boundary.mjs` (with `SHARED_CORE_AUDIT_BASE` set to the base commit) plus `audit-architecture-boundaries.mjs` and `audit-api-v1-cutover.mjs`, and review layering by hand: the audits don't catch logic in a view.
4. **Web (Vite), Next and Expo change together.** A screen change lands on all three, or the gap is written down.
5. **Two owner approval points per milestone:** its change list before it starts, and the gate result plus visual evidence before it merges into the integration branch.
6. **Nothing merges into `main` or deploys without the owner.** Changes reach `main` through a PR, then staging, then production. Never enable auto-merge.
7. **Migrations** that change or delete data need a backup first. Keep the migration graph linear; check numbers against the integration branch before adding one.
8. **Never commit** secrets, credentials, test passwords, personal emails, fixtures, logs, database files, `node_modules` or build output.
9. Small, complete changes. Where you must settle an open implementation detail, pick the safest default and record it as "my call: confirm or change". Never widen an option the owner chose.

## 3. Milestones M1-M18: status

Waves and each milestone's full change list are in Appendix C. "Built" means a candidate exists; none has been merged into the integration branch, and none has had the owner's second approval.

| Milestone | Status at packaging | Where | Gates and evidence | What's left |
|---|---|---|---|---|
| **M1** Booking and payment (wave 1) | **Candidate: backend green; web findings and Expo review open.** Codex-built, then fixed in the M1 Claude sessions: fee per worker booking (decision 14), suspension cancels every non-roster posted booking with one repost credit (decision 10; "my call"), M14 event producers (one `booking_confirmed` per booking, `offer_expired`, local links), AHPRA test updates for the new public-check rule, then the broad PG fixes (legacy refused offers EXPIRED again, cover backfill shifts rosterable again, no new offer on a single-user shift with no open date) with legacy tests updated where an owner rule replaced the old behaviour (each marked `# M1 rule:`). | commits `Grill M1: posted booking candidate` + `Grill M1: broad PostgreSQL fixes` | PG 16 broad `billing shifts workforce talent client_profile` **1,044 OK, 0 failures** (baseline 1,030 OK); focused 321/321; 74-plus suite 138/138; drift clean; shared-core build, Vite/Next/Expo tsc, architecture and API v1 audits pass; shared-core vitest 568/570 (2 load timeouts, 18/18 alone). agy web review done (web viewport, not native). | Fix the agy web findings in `milestones/M1_AGY_WEB_FINDINGS.md`. Likely real gaps against owner rule 4: no explicit confirm step on a free booking (finding 2) and no booked/pending result on checkout return (finding 1). The rest is presentation: reduced-dates state, pending markers and deadlines, roster vs posted wording, Talent offer-by-reference entry, Offers count, 44 px targets, focus rings. Expo review (agy Expo web export, then native). Owner questions (section 6, plus M1 question 6 in `M1_STATUS.md`). Add the combined M1+M14 test from `M14_FINDINGS_FOR_M1.md`. |
| **M2** Sign-in and accounts (wave 1b) | **First slice built.** Single-use two-factor challenge, trusted devices (Expo secure storage), challenge screens on Vite, Next and Expo with accessibility fixes. New enrolment stays off. | commit `Grill M2: ...` | SQLite and PG 207/208 (the error, `users.tests.BrowserTokenExposureTests.test_expo_origin_cannot_spoof_native_login_or_skip_cookie_csrf`, is pre-existing in the base); shared-core 572/572; tsc x4, drift, audits pass; signed-in API checks 44/44; agy web evidence done. After the 13:45 accessibility fix: shared-core 572/572 (72 files), Vite/Next/Expo tsc pass, architecture and API v1 audits pass (the `m2-a11y-*` logs). **New on the combined tree:** strict shared-core audit fails on 3 direct `apiClient` calls in `frontend_mobile/utils/nativeIdentityTransport.ts` (section 5). | Fix the 3 audit bypasses (move to named shared-core operations). Native Expo evidence (owner, local). Before enrolment goes on: the 8 conditions in `milestones/M2_STATUS.md` ("Before new enrolment is switched on"). |
| **M3** Attendance and kiosk (wave 1) | **First slice built.** 5 tries then 5-minute lock (server and native), 4-6 digit PIN with birth-year check, pharmacy-scoped manager unlock/reset on web and Expo, reset routes to PIN setup, offline warning on the pairing screen. | commit `Grill M3: ...` | PG attendance app 257/257, PIN suite 41/41; isolated `attendance_tests` modules match the base; kiosk `cargo test` 5/5; drift, shared-core build/tests, Vite/kiosk/Expo tsc, audits pass; agy web done. Kiosk acceptance release build (`run-tauri.mjs build --no-bundle`) passes; Tauri files restored to the base; agy Expo web-export evidence done (`milestones/agy-reports/m3-visual-expo.txt`). The strict shared-core audit on the combined tree found no M3 bypass. | agy polish findings (44 px targets, focus ring, badges). Native Android capture. Owner "my calls" (section 6). |
| **M14** Notifications (wave 1) | **Foundation built.** Catalogue, per-(user, key) dedupe, inbox with important first, preferences, cross-device read state, booking event receiver, roster publish/republish through `emit_alert`, web Alerts page, Expo alert settings. | commit `Grill M14: ...` | PG `notifications` + roster suites 91/91; shared-core 570/570; Vite/Expo tsc, drift, audits pass; agy web and Expo web-export evidence done. | Reminders slice (24 h and 2 h) after M1 lands: proposal in `milestones/M14_REMINDER_SLICE.md`, waiting on owner approval. Expo polish findings 1-8 (`M14_STATUS.md`). Next alerts: decision 39. Native Android capture. |
| M4, M5, M6, M7, M8, M9, M10, M11, M12, M13, M15, M16, M17, M18 | Not started. | — | — | Owner confirms each change list (Appendix C) before it starts; follow the waves. |

## 4. Dependencies and waves

In short (full table in Appendix C): **wave 1** M1, M14 foundation, M3 basics; **1b** M2, M4, M10, M9 (two at a time; M2 owns the shared sign-in and settings files, M10 owns roster validation while it runs); **wave 2** after M1 lands: M5, M6, M11, M15, M18, and M7 then M12 (M14 reminders use M1's booked event; M11 needs M10, its outside cover needs M1 and M5); **wave 3** M8, M13, M16 (M8 needs M5 and M6); **last** M17 release readiness. M1 owns the "booked" event, M14 owns delivery, each area owns the decisions that create its own events.

## 5. Gates

### Known baselines
- **PostgreSQL 16, integration `a0b8d01e`:** 2,796 tests with the same **27 failures as `main`** (corrected 27 Nov). Compare against that list, not zero.
- **SQLite gate** (`core.contract_test_settings`): on `main` `1f00f6b4`, `attendance notifications` gives 31 failures and 18 errors. Compare each branch against it.
- Run identities per milestone are in the status files (section 3 summarises them).

### Run on this branch (combined tree, 29 Nov, no Docker, no PostgreSQL)
| Gate | Result |
|---|---|
| Migration drift, SQLite (`manage.py makemigrations --check --dry-run`, `core.contract_test_settings`) | **No changes detected** |
| Migration graph | Linear: `client_profile` 0094→0095→0096→0097, `billing` 0005→0006→0007→0008, `notifications` 0005→0006. No number clash. |
| shared-core `tsc` build | pass |
| Vite `tsc --noEmit -p tsconfig.app.json` | pass |
| Kiosk `tsc --noEmit -p tsconfig.kiosk.json` | pass |
| Next `tsc --noEmit` | pass |
| Expo `tsc --noEmit` | pass |
| `audit-architecture-boundaries.mjs` | passed |
| `audit-api-v1-cutover.mjs` | passed |
| `audit-shared-core-boundary.mjs`, strict, `SHARED_CORE_AUDIT_BASE=7dd48c6b` | **FAIL: 3 new client bypasses**, all in M2's `frontend_mobile/utils/nativeIdentityTransport.ts`: `apiClient.post('/users/login/2fa/')`, `apiClient.post('/users/login/2fa/email/')`, `apiClient.post('/users/change-registration-email/')`. The candidate sessions could not run this strict check (their source copies had no git base). Fix: add or reuse named shared-core operations. |

Not run on the combined tree: any backend test suite, shared-core vitest, lint, builds, the API replay and URL/OpenAPI/Celery identity checks, browser e2e. The first full combined gate is still due.

### What a full gate is (before anything leaves for `main`)
API replay, URL/OpenAPI/schema/migration/Celery identity, every CI suite on the exact commit, PostgreSQL 16 backend suites, shared-core vitest, Vite/Next/Expo typecheck, lint, tests and build, the three audits, and the browser e2e passes from the README. Explain every difference against the previous baseline.

## 6. Open owner questions

From the plan:
- **Decision 17:** is a region also an escalation step? (Confirmed 29 Nov except this point.)
- **Decision 39:** one alerts inbox on web, Next and Expo; Next's alerts surface is still a "my call".

From M1 (`M1_STATUS.md`):
1. Talent: the anonymous Talent entry offers an existing public post by reference; the named-profile composer stays where identity was already authorised. Agreed journey?
2. Amendments to hours/breaks on recurring or payroll-locked work are refused (notes only). Accept for M1?
3. Trial starts at the billing contact's/owner's join date in the pharmacy time zone. Right for existing and new pharmacies?
4. Interest-only applicants lose "Shift filled" once M14 suppresses the legacy send: accept, or add `application_not_selected` (M14's call: add it)?
5. My call: own-staff and member-held posted bookings are cancelled too on a confirmed suspension (decision 19).
6. A staff self-claim on a PLATFORM post now hits the public checks. Does a fully verified staff member's claim on a PLATFORM post still book at once, or must the manager book it (decision 70)? Not verified.

From M14 (`M14_STATUS.md`):
1. Same as M1 question 4.
2. Single-shift republish notices are generic ("Your roster was updated"). OK? (My call: generic.)
3. After a single-shift republish, "Publish week" alerts the whole team even if the manager chose "nobody" for that shift. (My call: keep.)
4. Approve the reminder slice (`M14_REMINDER_SLICE.md`).

From M2 (`M2_STATUS.md`): two-factor fails closed if the `security` cache is down (my call: keep); 2-hour browser session for an unticked box, 30-day trusted devices (unchanged); pre-existing UI items left to a design pass (my call).

From M3 (`M3_STATUS.md`): offline warning uses `navigator.onLine` (my call: keep); a reset worker's break action asks no PIN until a new one is set (my call: keep); UI polish as a small follow-up (my call); `run-local-backend.ps1` needs `$ErrorActionPreference='Continue'` around the python call to run under Windows PowerShell 5.1 (shared script, owner's call).

The plan's other open items are in Appendix D.

## 7. What the cloud cannot do: local checks for the owner

The cloud has no Docker Desktop, no agy profiles, no Android emulator or real devices, no Windows kiosk toolchain and no access to the owner's local previews or fixtures. Ask the owner (or a local Claude session) for:

1. **Native Expo evidence** on the SDK 58 dev client (`com.chemisttasker.expolocal`, emulator CT_PR165), labelled native, separate from web-viewport shots: **M2** (challenge, trusted device in secure storage, account swap, locked state, native return; steps in `M2_STATUS.md` "Open"), **M14** (Notifications, alert settings, read state; `M14_STATUS.md` "Evidence"), **M3** (kiosk status and PIN screens), **M1** (Active Shifts, reduced dates, booking changes). The machine was short of memory on 29 Nov, so none was captured.
2. **agy visual reviews** (`--lane visual`): M1 web and Expo, any later UI change.
3. **PostgreSQL 16 gates** on the disposable local service, and the full gate in section 5.
4. **Kiosk Tauri release build** on Windows (Strawberry Perl, short `CARGO_TARGET_DIR`; `M3_STATUS.md` "Rust build").
5. **Signed-in previews** with the seeded fixtures (they and their test passwords are local only).
6. Stripe test-mode checkout and webhooks end to end, and Expo payment return.

## 8. Next steps for Codex, in order

1. Read Appendix A and the status file of the milestone you touch.
2. Fix the 3 shared-core audit bypasses in `nativeIdentityTransport.ts` (M2) and rerun the strict audit against `7dd48c6b`.
3. M1: backend is green. Fix the agy web findings (`milestones/M1_AGY_WEB_FINDINGS.md`, findings 1 and 2 first) on Vite, and the same screens on Next and Expo. Then add the combined M1+M14 test from `M14_FINDINGS_FOR_M1.md`.
4. M3: the small UI polish follow-up (agy findings), then the owner's integration decision.
5. Run the first full combined gate on this branch; compare with the baselines in section 5.
6. Put the open questions (section 6) to the owner; then the per-milestone integration decision (second approval point).
7. After M1 is approved: the M14 reminder slice. Then wave 1b/2 milestones, each starting with the owner's confirmation of its Appendix C change list.

## 9. How the work was done (so you can continue the same way)

Codex wrote the code (two accounts, one run per area at a time); Claude reviewed every diff, ran the gates and made small fixes by hand; agy (Gemini) did visual checks only, on web and on the Expo web export at phone width. Each milestone ran in its own Claude session with a status file as its handover. Manifests (`milestones/*-source-manifest.tsv`, made by `milestones/source-manifest.py`) list each candidate's changes against `baseline.tar` (= `7dd48c6b`).

---


## Appendix A: The four distinctions (verbatim from the final plan, section 1)


#### 1a. Who is doing the shift

| Kind | What it is in the code | Rules from your answers |
|---|---|---|
| **Pharmacy staff members** (your own team) | Internal roster (`workforce/roster`) and own-team posts (`FULL_PART_TIME` tier). Staff can also "claim" an own-team shift straight away when their employment role covers it (`shifts/browse.py:283`). That claim is the "instant booking" you asked about in GM-12-Q07: it exists only for your own staff. | The owner decides. Credential problems produce a notice, never a block. No ratings (GM15-36). No reliability incidents (GM-04-Q11). Timesheets and payroll apply. |
| **Favourite locums** (your own locum list) | The `LOCUM_CASUAL` tier. The "notify favourites" switch exists for each tier (`shifts/announcements.py:332-348`), which confirms GM-04-Q07. | Posted-shift rules: offers, payment, invoices. Full credential check at apply, send, accept, just before payment, and finalise. |
| **Group staff covering** (same owner chain or organisation) | The `OWNER_CHAIN` and `ORG_CHAIN` tiers. | Active staff of that chain or organisation are exempt from the credential block; the owner gets a notice instead (GM02-Q21). Everyone else gets the full check. |
| **Public locums** | The `PLATFORM` tier. | Full check at every step. The pharmacy's name and address stay hidden until payment (GM-11-Q07/Q08). Ratings apply. Reliability incidents count (GM-04-Q11). |

#### 1b. Internal roster shifts versus posted shifts

- **Internal:** roster shifts and own-team posts. No payment, no offer expiry, no cancellation fees. A cancellation notifies the poster and the roster manager, owner or admin (GM15-06).
- **Posted outside the team:** interest, then offer, then accept, then payment, then confirmed. During the 2-month trial, a confirmation step takes the place of payment (GM-16-W01). Everything about fees, cancellation bands, incidents, ratings and invoices applies only here.

#### 1c. Invoices versus timesheets

- **Invoices** are about money between parties:
  - a contractor or ABN locum invoices the pharmacy;
  - ChemistTasker sends its own GST tax invoice for its fee (GM16-Q15);
  - cancellation pay is a labelled invoice line, with no super (GM17-Q05).
  - Invoice screens are the finance workspace (`worker_finance/views.py`; web `pages/finance/FinanceWorkspace.tsx`; Expo `roles/shared/invoices/FinanceWorkspace.tsx`).
- **Timesheets** are records of time:
  - clock-in and clock-out from the kiosk or the planned phone location stamp, roster corrections, and payroll export for your staff;
  - for a locum, the timesheet is only the pharmacy's record. The locum's invoice is what gets paid (GM-09 Q2/Q3);
  - code: `workforce/timesheet_*.py` and `attendance/`.

#### 1d. Direct invite versus generated link

- **Direct invite:**
  - The owner or admin invites a named person, and it **expires after 7 days** (`DIRECT_INVITE_DURATION`).
  - New from Q-05: after it expires, Sara still sees the invite. She can't join directly any more, but she can **apply to join**.
- **Generated link:**
  - The owner or admin **chooses how long it lasts** when they create it (`expires_in_days`, default 14; validated in `memberships/views.py`). This confirms Q-08.
  - People apply to join through it.


---


## Appendix B: Every decision, 1-70 (verbatim from the final plan, section 3)


These are the points where your answers clashed with each other, contradicted the code, or asked me to settle something. Each one has **my call**. Confirm it or change it. Tick them off as you go through them with the developer.

**Status:**
- **My call:** waiting for your word.
- **Replaced:** a later answer overrides it; the replacement is named.
- **Settled by you:** your answers already decided it; it's listed so nothing gets lost.

#### Booking, payment and names (M1)
| # | Decision | Status |
|---|---|---|
| 1 | **Changes after confirmation.** Nobody changes a confirmed booking alone. Pay, site and time zone stay as agreed. A change to times, breaks or notes is proposed in the app, the revised pay is shown, and the other side accepts or declines. It's saved as a new version, and the original stands until it's accepted. A change of date or role needs a new post. | Confirmed by you, 29 Nov |
| 9 | **First payment wins, for each shift date.** The winner is the payment the server records first. The order in which the provider says "complete" doesn't decide it. A charge that loses is refunded automatically, and both sides are told. **Some dates from a multi-day offer:** Tom may book only some of the dates a worker accepted, but only after **the worker agrees to the reduced dates**; until she does, nothing is charged. Dates he doesn't book stay open. The final assignment keeps one winner per date and the server-side check against the worker's overlapping shifts. | Confirmed by you, 29 Nov (ask the worker first) |
| 10 | **A confirmed registration problem on a booked shift.** A missing document, a pending check or an unreadable register never cancels a booking. A **confirmed** suspension or cancelled registration **cancels her future posted bookings at once**. Tom is told straight away and offered an urgent repost with no extra fee, and support contacts Sara. An expired registration blocks new applications, and support reviews her existing bookings. | Confirmed by you, 29 Nov (option B) |
| 13 | **Trial.** 2 months, with **10 shift-days in total** and no weekly or monthly cap; each day booked counts as one. A shift posted during the trial can be confirmed for free until it starts, even after the trial has ended, as long as trial days are left. After the trial ends, its date can't be changed: a new post is needed, and that one isn't covered by the trial. A trial confirmation waives the ChemistTasker fee, and the worker is still owed the agreed pay. | Confirmed by you, 29 Nov |
| 20 | **Your own staff on your anonymous public post** get the full credential check, like anyone else (open call #19). | My call |
| 70 | **Own staff booked through your public post.** Public eligibility checks and manager booking still apply. The advertised outside rate is hidden from the staff member and their agreed rate applies. No ChemistTasker fee, and no trial day used. | Confirmed by you, 29 Nov |
| 22 | **Who learns whose name, and when.** Tom sees the worker's name at the step before payment or trial confirmation. The worker sees the pharmacy's name and address once she's booked. | My call |
| 37 | **The pharmacy's name is revealed only when she's booked** (paid, or confirmed in the trial). The grill branch already does this. M1 must keep it when it removes the single hold. Every notice, email and push follows the same rule. The worker's name reaches Tom at his offer or the step before payment (decision 22). The exact step for a job-board application and for a talent-card offer is set in M1's change list. | Built on the grill branch; M1 keeps it |

#### Sign-in and accounts (M2)
| # | Decision | Status |
|---|---|---|
| 21 | **Two-factor stays off** until web, Next and Expo all have the code screens. The setup API is live today, so the server must refuse new sign-ups to two-factor until then. | My call |
| 58 | **Phone unlock:** face, fingerprint, or the phone's own passcode as the PIN option. No separate app PIN, because it would be weaker and is one more thing to forget. The offer screen wording gets fixed (GM27-Q03, GM01-Q11). | My call |
| 68 | **Phone numbers (GM01-Q18).** Omar keeps his old number until he confirms the new Australian one. An overseas worker with no Australian number shows photo ID, which is built for Explorers. Overseas numbers checked by WhatsApp come after launch, together with WhatsApp two-factor. | My call |

#### Pharmacies, chains, memberships and onboarding (M4)
| # | Decision | Status |
|---|---|---|
| 6 | **Public posting:** Tom posts publicly once the ABN is confirmed. A named reviewer checks afterwards and tells Tom. Only a failed check pauses public posting. | My call |
| 16 | **Persona switch both ways.** The same membership can carry a worker role and the admin flag, whichever came first. The switcher shows both. | My call |
| 17 | **Chains and regions.** Each pharmacy belongs to **one owner chain** and at most one organisation. **Regions become a separate, custom level** inside an organisation: the region manager defines which pharmacies are in her region, as she prefers (Grace manages only her region, Q-06). The database stays as it is; screens and rules allow one owner chain. *My reading:* a region can also be an audience and escalation step between the owner chain and the whole organisation. This replaces your earlier "defer regions" (GM-04-Q02). It's in M4 (defining regions) and M5 (the escalation step). | Confirmed 29 Nov; **my reading of the region step needs your yes** |
| 18 | **Proprietor pharmacist.** If someone else sets up the pharmacy, they name the proprietor pharmacist, who gets an AHPRA check and an SMS to confirm. The pharmacy email and phone become required. | My call |
| 19 | **The group warning instead of a block** (GM02-Q21) applies only to a genuine, current group relationship (built), and only to conditions you accept as warnings: a missing document, a pending check or an unreadable register. A **confirmed** suspension or cancelled registration blocks pharmacist work for every audience, the group included (see 10). This reopens my earlier "settled". | My call |
| 60 | **ID documents are deleted as soon as the check gives a result.** This is built on the grill branch. Still to do: handle a delete that fails, purge the old stored copies (after a backup, and with your word, because it's production data), and confirm how long the OCR provider keeps images. Other documents are kept 7 years; that record is separate work in M4. | Built; M4 finishes |

#### Posting, audience and matching (M5)
| # | Decision | Status |
|---|---|---|
| 5 | **Escalation continues until the shift is confirmed** (paid or trial-confirmed). Today automatic escalation skips any shift that has interest (`shifts/escalation.py:90`), so one application stops the widening. M5 changes that. Each newly opened group is told; group broadcast stays off; opt-in availability alerts carry on. | My call |
| 15 | **The $50/hr floor** is a ChemistTasker minimum for locum pharmacists. If the award gives a higher minimum for that classification and time band, the higher figure applies. Other casual roles use the award minimum for their column. Full and part time stay as they are. | My call |
| 32 | **Share links:** public shifts share freely. Audience-limited links need sign-in plus the audience check, and they close with the shift. Fix the broken sitemap links. | My call |
| 55 | **Repeating posts** run up to 6 months. A past shift can be copied, or its pattern repeated (GM-23-13 to 15). | Settled by you |
| 64 | **Owners and group admins** see their own pharmacies' shifts in their workspace. The public board on Next stays open to them, but seeing a shift there gives no right to manage it (OD-18). | My call |

#### Money: fees, invoices, subscriptions and cancellations (M6, M8)
| # | Decision | Status |
|---|---|---|
| 2 | **Reliability warning.** It starts at 3 counted incidents within 6 months, and comes off after **6 months** with no new incident. | Confirmed by you, 29 Nov |
| 3 | **When the pharmacy cancels,** ChemistTasker keeps its fee; support can give a credit case by case. **When the worker cancels,** Tom gets a refund, or the shift is reposted as urgent, and the fee is kept only if a replacement works. | My call |
| 4 | **Invoice reminders:** an automatic one 4 days after sending, and Sara can send her own with a note at any time. | My call |
| 8 | **Reliability counts public bookings only**, as your GM-04-Q11 says. *Corrected 27 Nov:* my earlier call counted every posted tier. It goes by **how the booking was made**: a favourite who books through a public post counts. The booking's source is saved when it's confirmed (`shifts/engagement.py`), so later membership changes don't rewrite it. Every support case is recorded, even when it counts as no incident. | My call |
| 14 | **Fee per day:** **$30** for 1 day, **$50** for 2, and **$20** for each extra day, per booking (one worker on one post). Two workers on different days pay as two bookings. | Confirmed by you, 29 Nov (option A) |

#### Ratings, talent and availability (M7, M12)
| # | Decision | Status |
|---|---|---|
| 7 | **Ratings** appear only after the first completed posted shift between a pair. Later shifts only ask "would you work with them again?". | My call |
| 23 | **Every talent post is anonymous** at launch, to everyone except its author. Named posts come back later as a paid feature. | My call |
| 24, narrowed by 41 | **Contact details** (phone numbers, emails, links) are detected and masked in talent posts, shift cards and descriptions, and application and offer notes, with a gentle warning to the writer. Emails come out of every chat and chat search. Exception: an Explorer may share her CV and contact details with a pharmacy she's connected with. | My call |
| 25 | **Two expiry clocks.** A talent post lasts 30 days, with a reminder and a one-tap renew. An undated availability is confirmed at 2 months, and removed 7 days after no reply. | My call |
| 34 | **Booking from the talent board:** the owner, plus admins and managers with roster rights, checked on the server. | My call |

#### Leave, roster, cover and calendars (M10, M11, M16)
| # | Decision | Status |
|---|---|---|
| 26 | **Leave balances** come only with ChemistTasker payroll, after launch. | My call |
| 27, refined by 52 | **Leave clashes.** Approved leave blocks *new* assignments. Pending leave and clashing requests get a warning. | My call |
| 52 | **Leave on the roster.** When Tom approves leave, he chooses what happens to Omar's shifts on those days (GM-06-Q06). They stay on the roster, marked with the leave type, for timesheets and payroll, and Tom can open them for cover. | My call |
| 28 | **Roster publish notice:** "your roster is published", with no acknowledgement step. | My call |
| 29 | **Cover and swap deadline.** On the day, a request still goes through with a "contact your manager" banner. Requests close 24 hours after the shift ends. | My call |
| 30 | **R06 paid cover.** A roster gap filled from outside the team uses that tier's posted path: open until paid, the tier's fee, or trial confirmation. Your own staff covering it stays an internal swap with no fee. | Settled by you |
| 53 | **Calendar access.** A booked locum sees the pharmacy's communication calendar only on the dates she works there, enforced on the server and with no birthdays. Owners and managers get a daily overview. Every calendar change is kept. | My call |
| 54 | **Personal calendar link, both ways, at launch.** Out: a worker's own shifts (booked and rostered) appear in her phone calendar on Android and iOS and update by themselves. In: busy times from her phone calendar come in as "unavailable" blocks in her availability, if she turns that on. The pharmacy's communication calendar is never linked. | Confirmed by you, 29 Nov (both at launch) |
| 69 | **Draft roster staff (GM-07-W03).** A draft is private and Tom can change it freely (GM-07-Q01). So deleting a draft shift removes its draft assignments only, never the person's membership. | My call |

#### Notices, chat and hubs (M14, M15)
| # | Decision | Status |
|---|---|---|
| 35 | **The booking chat** closes **7 days** after the last booked shift, and stays as read-only history. | Confirmed by you, 29 Nov |
| 36 | **Who can chat:** your own team and favourites at any time. Anyone else only once a booking is paid or trial-confirmed. Applying or an offer never opens a chat. | My call |
| 38 | **Notices that can't be switched off** go by app and email: money changes, restrictions and account actions, security, and bookings confirmed or cancelled. Everything else, each person chooses app, email or both. Tag emails can be switched off. | My call |
| 39 | **One alerts inbox** on web, Next and Expo, with important notices on top and "see all". Chat gets its own badge and screen. | My call |
| 40 | Reminders for roster shifts too. | **Replaced by 51** |
| 51 | **Reminders.** 24 hours and 2 hours before, only for posted shifts booked by someone from outside the team: favourites, group cover and public locums. Your own staff get no notice for each shift, only "roster published" or "roster updated" (email and app) for the shifts that changed (GM-23-26/27). A shift change replaces its reminders. Today's single 12-hour email goes. | My call |
| 42 | **Virus check:** a scanner on the server (for example ClamAV). Each upload is held until it's scanned. It goes on staging first. | My call |
| 43 | **Full emoji** in chat, and any emoji as a reaction. | Settled by you |
| 44 | **Removed and suspended members.** A removed member loses the pharmacy's chats. A suspended registration doesn't touch team chat. | My call |
| 45 | **Three Expo chat fixes** before launch. On the phone, the public hub opens in the browser. | Settled by you |
| 62 | **Security codes** go by email only. The app notice just says "check your email". | Settled by you (GM26-Q44) |
| 65 | **Read on one device means read everywhere.** Open screens refresh straight away. | Settled by you (GM25-Q11) |

#### Attendance (M3)
| # | Decision | Status |
|---|---|---|
| 11 | **PIN lock** changes from 15 to 5 minutes. | Settled by you |
| 12 | **Offline kiosk:** keep the limit already built on how long it can stay offline, for security. Show the warning. | My call |

#### Explorers, public site and accounts (M13)
| # | Decision | Status |
|---|---|---|
| 31 | **Explorer upgrade:** the direct staff invite starts it, and both sides are told. Explorers still can't be admins. | My call |
| 33 | **Existing Explorer admin rows** are ended in the release, after a backup and the production count. They change only on your word at deploy time. | My call |
| 56 | **Next is the public home** for public boards, explore and organisations, hubs, legal pages and the sign-in entry. Vite stays the signed-in dashboard; its public copies redirect to Next. All three boards behave the same. | My call |
| 59 | **Deleting an account.** Pause is offered first; then she gives a reason. Her booked shifts must be cancelled under the normal rules first, and interests and offers close at once. After a **30-day** waiting period, her personal details are deleted. Invoices and the records the law needs are kept for 7 years. | Confirmed by you, 29 Nov |
| 67 | **Availability on Next (GM-19-Q13):** not at launch. Availability is a signed-in task in Vite and Expo, and Next links to it. | My call |

#### Marketplace (M9)
| # | Decision | Status |
|---|---|---|
| 46 | **Launch scope.** The goods marketplace runs on Next and Expo, and Vite links to Next. Everyone can list unscheduled, general-sale stock (what you called "S1": vitamins, skincare, first aid) and everyday items. **S2 is pharmacy to pharmacy only:** a verified pharmacy account sells, and only another verified pharmacy buys. Turn on listings, chat contact, commitments, escalation and catalogue lookup. Turn off ethical access applications, and hide Expo's ethical entry. Before S2 is switched on, check the state rules on supplying S2 between pharmacies. | Confirmed by you, 29 Nov (A, A) |
| 47 | **GM21-Q15 (private trades between verified pharmacies)** is the rule for the future ethical marketplace, not for launch. W01's "no ethical yet" wins. | My call |
| 48 | **Publish at once.** The automatic prohibited-items check at submit stays. The human pre-review goes. Reports go to the ChemistTasker admin area, which removes items. Product suggestions wait for admin approval. | My call |
| 49 | **Who sees a listing.** A public listing shows to everyone, with the seller hidden until a chat starts (as today). A group listing's public preview hides the seller, and only checked members of that group can contact or buy. Today the public list ignores the audience, so this needs a fix. | My call |
| 50 | **Prices and updates.** The price can change until a deal is accepted. No GST and no ChemistTasker fee on trades. Changed terms are emailed to everyone who accepted. Every update goes by app and email, through M14. | Settled by you |

#### Phones, parity and release (M17, M18)
| # | Decision | Status |
|---|---|---|
| 57 | **Offline.** Saved shifts show for up to 14 days and are cleared at sign-out. Only safe actions queue while offline: notes, availability edits and the clock-in location stamp. Applying, offers, payment and booking need a live connection, because "first payment wins" can't be decided offline. Calendar and Maps re-check the booking before they open. | My call |
| 61 | **Support area.** Disputes, appeals, reports and support cases all go to the existing ChemistTasker admin area. Every admin action is recorded permanently and shared on request. | Settled by you (GM26-Q37/38, GM15-23) |
| 63 | **Older iPhones:** keep today's minimum, iOS 16.4 (iPhone 8 or newer). | My call |
| 66 | **Readiness checklist.** Every milestone ends with the same checklist for web, Next and Expo: same tasks, larger text, recovery steps, and the phone-to-web handoff. The orchestrator owns it (GM25-Q17/Q18). | My call |

**From the earlier open calls:** #5, #6, #9 to #11, #13 to #15 and #17 match your answers. #2 to #4, #7, #8, #16 and #18 aren't touched by them.

---


Status overlay, 29 Nov: decisions 1, 2, 10, 13, 14, 17, 35, 46, 54 and 59 are confirmed by the owner (17 except whether a region is also an escalation step). Decision 14's fee rule is implemented in the M1 candidate (per worker booking). Decision 10/19's scope is implemented in M1 as a my call (section 6). Each other decision's status is the one in its row; its milestone's build status is in section 3.

## Appendix C: Milestones, waves and change lists (verbatim from the final plan, section 4)


#### How each milestone runs
The details are in the developer handover, section 3. In short:
1. **Before it starts,** you confirm its change list.
2. **Codex writes the code,** and I review every diff myself.
3. **Screens change on web, Next and Expo together.** agy checks the visuals.
4. **The full gate runs,** and we confirm the result together.
5. **It merges into the integration branch.** Nothing goes to `main` without your word.

#### Waves
Milestones in the same wave touch different files, so they can run side by side. In practice that means **2 or 3 at once**: two Codex accounts, one run per session at a time, plus the second Claude account for orchestrating sessions.

| Wave | Milestones | Starts when |
|---|---|---|
| **1: first slots** | **M1** booking and payment, the **M14** delivery and inbox foundation, **M3** attendance basics | Once you confirm section 3, and once M1 and M14 agree the "booked" event that M1 sends and M14 delivers. If M1's money decisions (9, 13, 14) take longer, M3 takes its slot. |
| **1b: independent** | **M2** sign-in, **M4** pharmacy and membership, **M10** employment and leave, **M9** goods catalogue | Two at a time. M2 owns the shared sign-in and settings files; M10 owns roster validation while it runs. M9 starts once you confirm its scope (decision 46). |
| **2: after booking settles** | **M5**, **M6**, **M11**, **M15**, **M18**, and **M7 then M12** | M1 has landed. M14's reminders use M1's "booked" event. M11 needs M10, and its R06 outside cover needs M1 and M5. M15's booking chat uses the same event. M18 needs M2 (sign-out cleanup) and M1 (the booking check). |
| **3: cross-area** | **M8**, **M13**, **M16** | M8 needs M5 and M6, and it brings the minimum support case workflow forward. M4's "remove a member with a paid booking" finishes once M8's cancellation service exists. M7's reliability display needs M8's incident data. M13 needs M4 and M5. M16 needs M11, M1 and the availability work. |
| **Last** | **M17** release readiness | Every launch milestone has landed. It's the integrated rehearsal and sign-off. |

**Who owns what:** booking (M1) owns the "booked" event; notifications (M14) own delivery; each area owns the decisions that create its own events. Every milestone has two approval points: its change list before it starts (role journeys, Vite, Next and Expo screens, API and migration effects, notices, acceptance cases), and the evidence after it finishes, before it's merged in.

**Phone checks:** a phone-sized browser screenshot only proves the web layout. Expo changes also need Expo captures and native checks: navigation, permissions, keyboard, accessibility, app lock and the payment return. Expo work uses the Expo native skills on top of ponytail, impeccable and ui-ux-pro-max.

#### What each milestone changes
"Kinds" says which of the section 1 kinds a milestone covers, so they don't get mixed up.

**M1 Open until paid** (wave 1, largest; Codex sol). Kinds: posted shifts, all outside tiers.
- **Booking:**
  - Applying, an offer or an acceptance never closes a posted shift. The first paid booking, or trial confirmation, wins; the others are told it's filled.
  - Losing payments are refunded automatically. Multi-day offers are checked in full (decision 9).
  - A declined or expired offer keeps the shift open and tells Tom.
- **Trial and requirements:**
  - The trial caps (2 a week, 6 a month, 10 in total) and its confirmation step (decision 13).
  - Requirement requests (ID, cover, vaccination) must be done before the final step.
- **Names:** the reveal step: the worker's name before payment, the pharmacy's name once booked (decisions 22, 37). Own staff on public posts get the full check (20). The AHPRA rule (10).
- **Payment:** booking from a talent post by reference. The pay link opens the browser and comes back to the app (LAUNCH-01). Pills payments stay in the app.
- **Files:** `shifts/offers, assignment, finalize, payment_deadlines, pharmacy_visibility`, `billing/checkout_reservations, shift_payments, tasks`; offer, active-shift and checkout screens on web, Next and Expo.

**M2 Sign-in and phone security** (wave 1). Kinds: all accounts.
- **Two-factor:**
  - Code screens on web, Next and Expo: email and authenticator now, WhatsApp later.
  - Backup codes, and trusting a device for 30 days. Two-factor stays off until all three apps have the screens (decision 21).
- **Sign-in:**
  - A captcha after 3 wrong passwords. After 5, an email code or a 1-hour wait.
  - The 2-hour session when "keep me signed in" is unticked.
  - A list of signed-in devices, with sign-out everywhere.
  - A gate on the pharmacist hub until AHPRA is checked.
- **Phone:** unlock wording and options (58), the last work area (GM27-Q04), and phone-number changes (68).
- **Records:** one versioned set of terms, with each agreement recorded (GM26-Q41).
- **Email correction:** carried through the sign-up screens; the old address loses any claim once corrected (GM01-Q03).
- **Profile fixes:** C08 and C10.
- **Files:** `users/`, auth and profile screens.

**M3 Attendance and timesheets** (wave 1). Kinds: own staff (timesheets and payroll); locums (optional location stamp).
- **Clocking:**
  - The optional phone clock-in by location (Expo).
  - Differences of more than 15 minutes are flagged.
  - A note at clock-out.
- **Corrections:**
  - "Set as rostered" for each wrong entry.
  - Workers can challenge a correction.
  - Break length, and whether the break is paid.
  - A warning when there's no clock-out.
- **PIN and kiosk:** PIN rules (5 tries, then a 5-minute lock), and the offline warning (11, 12).
- **Exports and history:** the payroll spreadsheet export. Each person sees their own history.
- **Codes and security:** kiosk and security codes go by email only (62). Security candidate B63.
- **Files:** `attendance/`, `workforce/timesheet_*`, kiosk and timesheet screens.

**M4 Memberships, pharmacy setup and onboarding records** (wave 1). Kinds: own staff, admins, Explorers; direct invite versus generated link.
- **Invites:** an expired direct invite can still be used to apply to join.
- **Admins:** group admins invite, and chief admins appoint.
- **Removing a member:** confirmed bookings must be sorted out first.
- **Decisions:** 6, 16, 17, 18 and 19, plus the group-membership check.
- **Pharmacy setup:** the setup reminder visible on Expo too, and the hints while onboarding.
- **ID files:** finish the deletion that is already built: failed deletes, purging old copies (backup and your word first), and the OCR provider's retention (60). A separate 7-year record for other documents.
- **Security:** candidate B62.
- **Files:** `memberships/`, `organizations/`, `onboarding/`, pharmacy and membership screens.

**M10 Employment and leave** (wave 1). Kinds: own staff, internal roster only.
- Seven employment types, with pay rules.
- Expiring terms remind Tom and stop rosters.
- A contracted-hours difference warning, only with ChemistTasker payroll.
- At leave approval, Tom chooses what happens to the shifts (52).
- Leave notices and clash warnings (27).
- Balances wait until after launch (26).
- **Files:** `workforce/employment_engagement_service, leave_service`, leave and terms screens.

**M14 Notifications** (wave 1). Kinds: everyone; it carries every other milestone's notices.
- **The list:** one agreed list of notices. The must-send list (38). A choice of app, email or both for everything else.
- **Delivery:** a delivery log with no repeats and with retries. Read state shared everywhere, with live refresh (65).
- **Inbox:** the alerts inbox and the alerts page on web, Next and Expo. Chat comes out of Expo's alerts (39).
- **Reminders:** 24 hours and 2 hours, outside bookings only, and replaced when the shift changes (51).
- **Roster notices:** publish and update notices for own staff (28, 51).
- **Files:** `notifications/`, `users/task_dispatch.py`, the reminder task in `shifts/tasks.py`, notification screens.
- Other milestones only *call* it.

**M5 Posting and audience** (wave 2, after M1). Kinds: posted shifts.
- **Posting:**
  - Minimum pay and date checks (15).
  - The pharmacy's local time.
  - Private drafts.
  - Changes notify interested workers.
  - Repeating posts up to 6 months, and repeating a past shift (55).
- **Audience:**
  - Escalation, automatic and manual, continues until the shift is confirmed, even when there is interest (5).
  - Emails when a shift goes public.
  - A filter for shifts starting within 24 hours.
  - An email to Tom 48 hours before an unfilled shift.
  - Availability matching that skips booked workers and includes escalated shifts.
- **Sharing:** share links and the sitemap (32).
- **Owner and group-admin scope:** owners and group admins see their pharmacies' shifts (64). Security candidate B65. The auto-publish setting (C11).
- **Files:** `shifts/escalation, announcements`, posting wizards, `core/sitemap`.

**M6 Fees, invoices and subscriptions** (wave 2, after M1). Kinds: invoices only, not timesheets.
- **Prices:** the per-day price (14). The full cost shown before posting.
- **Invoices:**
  - The ChemistTasker GST tax invoice.
  - Invoice reminders (4).
  - The organisation invoice menu.
  - Cancellation pay as a labelled invoice line, with no super.
- **Subscriptions:** seats bought on the website; grace periods of 7 days, with warnings; Pills held and returned.
- **Files:** `billing/` (not checkout), `worker_finance/`, finance screens.

**M7 Ratings and reliability display** (wave 2). Kinds: posted tiers only.
- Ratings for first-time pairs (7).
- "Would you work with them again?" counts.
- Reliability details, such as shifts done.
- A private block.
- **Files:** `ratings/`, part of `talent/`.

**M12 Talent board and availability** (wave 2, after M7). Kinds: favourite and public locums, and Explorers posting for themselves.
- **Talent posts:**
  - Anonymous posts (23).
  - Masking contact details (24, 41).
  - One live post per person, with the 30-day clock (25).
  - Booking rights (34).
  - Distance and pay filters.
  - The heart saves a post privately.
  - "No reviews yet".
  - Filters and paging on the server.
- **Availability:**
  - Blocked dates.
  - The 2-month confirmation.
  - Past dates are blocked.
  - Unavailable blocks for own staff (GM-19-Q11).
- **Files:** `talent/`, `shared-core/domains/talent`, talent and availability screens.

**M11 Roster, cover and calendars** (wave 2, after M10). Kinds: own staff, internal roster; plus booked locums for calendar access.
- **Roster:**
  - Draft versus published.
  - Notices on republish.
  - The cover and swap deadline (29).
  - R06 paid cover through the posted path (30).
  - Draft staff (69).
- **Leave and labels:** leave labels (52), and clear labels for roster versus posted shifts.
- **Calendar:**
  - Working-day calendar access for locums (53).
  - The daily overview.
  - A history of every calendar change.
- **Files:** `workforce/roster/*`, `team_calendar/`, roster and calendar screens.

**M15 Chat and hubs** (wave 2, after M1). Kinds: own team and favourites at any time; everyone else only after a booking.
- **Who can chat:** the booking channel opens at payment and closes 7 days after the last shift (35, 36).
- **Groups:** only owners and admins start groups.
- **Moderation:**
  - report, block and mute, with set durations;
  - admins remove messages.
- **Messages and files:** emails hidden (41); the virus check (42); full emoji (43); removed members (44).
- **Hubs:** posters are checked in the wider hubs only.
- **The three Expo chat fixes** (45). These can go first as a small separate piece.
- **Files:** `chat/`, `users/presentation.py`, `pharmacy_hub/`, chat and hub screens.

**M18 Phone-only fixes** (wave 2, after M2). Kinds: workers on Expo.
- Saved shifts expire after 14 days and are reliably cleared at sign-out.
- Calendar and Maps re-check the booking first.
- Private invitations are cleared at sign-out and on expiry.
- The offline queue for safe actions only (57).
- **Files:** `frontend_mobile/app/next-shifts.tsx`, `features/nextShift`, `features/share`.

**M9 Marketplace** (any wave; it shares no files). Kinds: goods trading between members.
- Decisions 46 to 50.
- Switch settings and the ethical entry off.
- A public list that respects the audience.
- Publish at once, with reports.
- Price changes until acceptance.
- Relist and cancel.
- The receiving manager's decision.
- Product suggestions.
- Update notices through M14.
- The same actions on Next and Expo.
- **Files:** `marketplace/`, Next and Expo marketplace screens.

**M8 Cancellation, disputes and refunds** (wave 3, after M5 and M6). Kinds: posted shifts only.
- The fee bands and the lower fee at a cutoff.
- Mutual cancellation confirmed by both sides.
- Proof only if disputed.
- Incidents counted within 72 hours.
- Warnings (2, 8).
- 14 days to appeal, and 5 days for an answer.
- Refund or credit (3).
- Referring a colleague as a replacement.
- The minimum support case workflow, brought forward from M17: disputes and appeals are recorded as cases in the ChemistTasker admin area (61).
- **Files:** `shifts/cancellation.py`, a refund service in `billing/` (new; M1 owns `checkout_reservations` and `payment_events`, so M8 calls them), dispute screens.

**M13 Explorers, public site and accounts** (wave 3, after M4 and M5). Kinds: Explorers, visitors, all accounts for deletion.
- **Explorers:**
  - The Explorer upgrade by direct invite (31).
  - Ending Explorer admin rows (33).
  - Referee pages and notices in the app.
  - The learning hub without shifts (GM25-Q05).
  - "New to pharmacy" as a role choice.
  - Views counted once per post per day.
- **Public site:** Next as the public home (56).
- **Accounts:** account deletion with pause and a waiting period (59).
- **Files:** `users/api_account, account_deletion`, `onboarding/` (upgrade, referees), Next public routes, and the Explorer and account screens.

**M16 Personal calendar link** (wave 3, after M11). Kinds: workers' own shifts only.
- Shifts go out to the phone calendar, at launch.
- Busy times come in as availability blocks, at launch (54). M16 must land before M17.
- Never the communication calendar.

**M17 Release readiness** (last).
- **Support:** the support area in the ChemistTasker admin, and the permanent action record (61).
- **Privacy:** the "who sees what" page (GM26-Q39).
- **Security:**
  - Re-check the three security candidates.
  - Check secrets and configuration.
  - Collect the earlier security test as evidence (GM26-Q43).
- **Readiness checklist:** for each app (66).
- **Release practice:**
  - A launch and rollback rehearsal on staging.
  - Your real-iPhone test after the emulator checks.
  - Production reCAPTCHA keys (GM-26-W01, your action).
- **Owner checks:** ON-P03, the office checker and its Claude and Scrapling fallbacks, verified live.

---


## Appendix D: What to discuss together, and what's still open (verbatim from the final plan, section 5)


#### Decide one by one: unfinished screens (GM25-Q05)
For each screen, choose keep, finish, hide or remove. The list comes from the area research and one extra find. It isn't proven to be complete; M17's readiness checklist catches anything else.

| # | Screen | Today |
|---|---|---|
| 1 | Generic hub placeholder (Expo) | A placeholder screen |
| 2 | Owner hub (Expo) | Now uses the shared hub screen |
| 3 | Pharmacist learning (Expo) | Fetches resources |
| 4 | Explorer shifts (Expo) | Opens the shared Shift Centre. Your Q05 says no shifts in her learning hub |
| 5 | Owner onboarding steps and review (Expo) | Partly built |
| 6 | Legacy owner "create shift" (Expo) | An older path next to Post Shift |
| 7 | Organisation create (web) | Exists but has no route |
| 8 | Pharmacist interests (Expo) | Shows "Coming soon" (`roles/pharmacist/interests.tsx:20`) |

My suggestion:
- Hide 1 and 8.
- Remove 6 (Post Shift replaces it) and 7 (organisations are set up by ChemistTasker).
- Keep 2 and 3.
- Change 4 so it shows the public learning area.
- Finish 5 in M4.

#### Points you confirmed on 29 Nov
Decisions 1, 2, 10, 13, 14, 17, 35, 46, 54 and 59 are confirmed, as written in section 3. Still open from them: whether a region is also an escalation step (17).

#### Things you said you'd like to discuss (my call is in section 3)
| Item | Where it's settled |
|---|---|
| Proprietor pharmacist and SMS (GM-03-Q07) | 18 |
| Chains and regions (GM-04-Q02) | 17. Grouping by wider region ("70 km north of Brisbane") comes later. |
| The $50 floor (GM-10-Q02) | 15 |
| Persona switch both ways (Q-11) | 16 |
| Multi-day offers (GM-13-W01) | 9 |
| Leave balances (GM-06-Q05) | 26 |
| Contact-detail detection, Airbnb-style (GM-18-Q03) | 24, 41 |
| Overseas numbers and WhatsApp (GM01-Q18) | 68 |
| Connecting payroll (GM-09-Q6) | After launch. The spreadsheet export is in M3. |

#### Questions with no answer yet
- **Covered elsewhere:** most ids without an answer were asked again in another area, and you answered them there. For example, GM-23-01 to 12 are covered by GM-19 and GM-22, GM21-Q01 and GM25-Q01 by LAUNCH-01 and GM-21-W01, and GM-24-Q32 by GM25-C09. Nothing needs answering for these.
- **Owner actions:** GM-26-W01, the production reCAPTCHA keys. GM-26-W03 and W04, the node-forge patch and the minimatch exception; your W02 says you'll handle updates.
- **Deferred by you:** GM-23-W01, the simplified versus original planner.
- **Carried decisions** (D, E, F, P, R04 and NOPEN) were shown for confirmation. They stand as decided, except **D01, "acceptance reserves", which your answers reverse** ("open until paid", M1).
- **GM-07-W03 and GM-19-Q13:** my calls are decisions 69 and 67.
