> **1 December 2026 continuation:** The owner has authorized completing cumulative A+B+C. All six policy decisions are approved in [OWNER_APPROVED_POLICIES_20261201.md](OWNER_APPROVED_POLICIES_20261201.md). Earlier HOLD, unresolved-decision and environment statements below are historical. The active recovery and acceptance record is [RECOVERY_COMPLETION_20261201.md](RECOVERY_COMPLETION_20261201.md). Implementation, current-source acceptance and production authorization remain separate.

# Phase 1 — recovery, targeted implementation and verification

Prepared 1 December 2026, Australia/Brisbane. Repository: `chemisttasker11-ezy/ChemistTasker-Ezy1`. Delivery branch: `grill/orchestra-package-c-candidate`, draft PR **#281**. No merge, deployment, live financial operation, app-store release or production policy activation is authorized by this report.

## Source identity and recovery boundary

The initial remote candidate was independently verified as commit **`d8c6bcda76de4ff9aabca0fa92aa9e2329abefd1`**, tree **`bedbddc4f3bcf09a7de287a53343461314d513da`**. Package B, `f3496d2f0acd4ef89edf6661ce0cbeff53a5a982`, remains an ancestor. The complete targeted implementation checkpoint is **`e1e2692a5dea2e48a502928b7b7e65397b9fa646`**, tree **`8c29b75b219aeeb148bc94623bf5d80584e13e15`**. The subsequent documentation checkpoints contain this report and execution receipts without changing application behavior.

The original November engineering checkout was not accessible. Recovery inspected the available scratch workspace and surviving October worktrees before creating a fresh candidate checkout. This does **not** establish that unavailable local/unpushed work was preserved.

| Available material | Recovery result |
| --- | --- |
| October `ios-share-verification` and `release-rehearsal` snapshots | Preserved untouched, including their source, screenshots, ZIPs, logs and handovers. |
| Their Git worktree pointers | Both refer to the absent `/workspace/scratch/bfe6802f51e9/ChemistTasker-Ezy1/.git/worktrees/...` database. Their original branches, objects, stash and reflog could not be inspected or recovered. |
| November checkout or unpublished agent work | No recoverable November object database, branch, stash, reflog, recent patch or active prior engineering process was found in the accessible workspace. This is a limit of recovery, not evidence that none ever existed. |
| Historical payroll patch and release evidence | The loose payroll patch identifies itself as a proposal, not an applied change. It was retained, not silently integrated into the current policy. October checkpoints predate the December candidate and were not treated as current source. |
| Published candidate and owner card | The candidate was cloned without replacing old directories. The owner card was fetched at its explicit `c7496a78069b5ca3936d6774b1cc1f1d6a1abb6c` reference. |
| Current work | Three isolated implementation worktrees and a separate integration branch were used. Reviewed commits were cherry-picked without resets, force-pushes, discarded changes or destructive cleanup. Dependency symlinks were excluded from source commits. |

The final publication message must report the actual remote commit and tree returned after the non-forced push. The implementation checkpoint above is a verified local source identity, not a substitute for that remote observation.

## Publication transport and preserved local history

The shell could read GitHub but had no GitHub write credentials. Publication therefore uses the connected GitHub Git Data API. Each of the 22 reviewed local commits was reconstructed in order, with its complete tree SHA verified against the local original before any branch update. API-supplied author/time metadata changes the commit IDs; source trees do not change. The [publication mapping](PHASE1_PUBLICATION_MAPPING_20261201.json) records every local/remote pair. Local reviewed head `49002814cbd7f712d233c137640f3d3984a74311` maps to remote object `feb494fc299d2a1df660079788dbadc264db53ad`, both with tree `7e2784bc0faac129dfc01c97e0611723e18aeac7`.

The original local branch and its commit objects remain preserved. The verified incremental [Git bundle](evidence/phase1-integrated-20261201/original-local-history.bundle) additionally preserves the 22 original local commits and their metadata; it requires the original `d8c6bcda` repository history. Its SHA-256 is `17a888b67f0f28dd4d4c1860fdc24e6b7d1102991dc40dda0a39753fbfd3c07b`. Automatic review initially rejected public upload of this additional archive. The owner then requested an authorization prompt and explicitly selected **Include original history archive**, authorizing its public upload to this repository and candidate. The archive is included under that additional authorization; no alternate upload route was used before approval. The enclosing publication-record commits add documentation/archive material and are identified separately in the final remote readback. The branch update uses `force:false` and the expected original candidate head. Existing remote history is retained.

Automatic review initially rejected one immutable tree upload because it did not see explicit publication authority. Read-only checks established the user's attached sections 2, 7 and 9 authorize this exact repository and candidate, the destination is public, and the connected account has push access. The identical operation then passed review. No alternate destination, changed payload or permission bypass was used.

## What is implemented

### Optional GPS clock-in and clock-out

This implements the actual attendance requested in **GM-08-Q03** and **GM15-13**, rather than reclassifying the pre-existing private arrival stamp as attendance. The original answers are in [answers-all-379.txt](../codex-handover/research/answers-all-379.txt).

Eligible pharmacists and other pharmacy workers can open **Location attendance** from their profile, from the existing clock/breaks screen, or from an eligible confirmed next-shift card. The selected assignment is carried into the screen. The worker explicitly taps a clock action before the app asks for a foreground fix. The screen shows booking availability, local pharmacy times with timezone labels, active attendance and canonical history. Existing QR, PIN, breaks, hours and correction entry points remain available.

The server derives the worker, assignment, accepted occurrence and pharmacy. It checks current account/booking eligibility, coordinate validity, accuracy, freshness, simulated-location reporting and distance. Signed short-lived action challenges bind the account, assignment, booking snapshot, action and observed session. Canonical attendance transitions create the same sessions and events used by existing breaks, corrections and timesheets. A supporting receipt prevents duplicate events and rejects changed replays; it is not a second attendance engine.

The screen preserves an uncertain request exactly while it remains mounted, including a confirmed opposite action. A confirmation that has been sent cannot subsequently be cancelled by a retained UI callback. Navigation, account changes and a true background transition invalidate unfinished capture/challenge preparation. A temporary foreground permission-sheet `inactive` transition is treated separately. Malformed success responses do not discard retry identity or report success.

Raw coordinates and signed challenges are not persisted. The backend keeps only the digest, nonce, canonical event reference and necessary derived verification evidence. The app does not run a background location watcher. After a process restart, the worker reviews freshly loaded canonical history; raw GPS data is deliberately not made durable on the device. Invoicing does not gain a mandatory attendance dependency.

**Activation remains gated.** No owner-approved radius, accuracy or freshness numbers were located in the requirement corpus. Production remains disabled until the owner approves the required configuration. The explicit values in isolated tests are synthetic inputs, not production defaults or recommended policy. See [the GPS implementation and evidence report](PHASE1_GPS_ATTENDANCE_20261201.md) for variables, locking, retention and realistic spoofing limits. Device GPS cannot establish tamper-proof physical presence on a compromised client.

### Permanent two-way profile QR networking

**Profile QR** is available from eligible worker, owner, organization and authorized manager profile/account menus. The owner can create a stable code, choose eligible pharmacies, disable it or replace it. A worker can create a personal code without publishing a Talent Board listing. QR rendering reuses the installed QR/SVG dependencies and the existing renderer; no package or SDK upgrade was added.

The code contains only an opaque revocable identifier on the existing app scheme. Scanning opens a permitted professional preview; it does not create membership. Private email, telephone, identity-document, payment and referee fields are neither encoded nor returned in discovery. Minor display restrictions and Explorer exclusion remain in force.

| Direction | Canonical behavior |
| --- | --- |
| Authorized owner/manager scans a worker | Select an authorized pharmacy and explicitly send an invitation addressed to that worker account. The existing notification, accept/decline and favourite-membership operations remain authoritative. |
| Worker scans a pharmacy representative | Select a pharmacy explicitly shared by that currently authorized representative and submit a canonical application. The owner receives the existing application notification and uses the existing review/approve/reject controls. Approval is required before membership exists. |

Current authority is checked during resolution and again under locks during submission. Self-connections, cross-pharmacy writes, changed replays and ineligible accounts are rejected. Repeated pending intake reuses the canonical invitation/application where appropriate and cannot create duplicate membership. Authenticated applications remain tied to their original applicant account if an email address changes or is reassigned. Review calculations re-read employment defaults and payroll requirements after lock waits.

The only new entities are a revocable profile identity and minimal request receipts. There is no new favourites list, separate membership state or QR approval engine. The application path uses the canonical intake link relationship internally, with that supporting link inactive and expired rather than publishing a reusable invitation.

An uncertain native request is verified in SecureStore before transmission and recovered with the same UUID and payload after navigation or restart. Recovery is scoped to the API environment, account and login-session ID. It is cleared through the existing authentication lifecycle; no scanned display profile or authentication token is copied into the saved payload. Corrupt storage, interrupted cleanup or malformed/mismatched successful responses do not silently create a second request. Camera callbacks, code-kind changes and replacement consent have separate live guards against retained controls. An OS incoming link waits until the app becomes active before consuming its token; foregrounding resolves the read-only preview once and never submits a connection automatically.

All existing Manage Pharmacy paths remain: manual addition, direct invitations, generated links, favourite management, canonical applications, approval/rejection, staff categories, employment relationships, notifications and tenant/organization scope. Existing tests required outstanding valid invitations to remain usable after the original inviter loses scope, while notifying only current controllers. That established rule was preserved; a proposed stricter acceptance check was removed when the original regression exposed the incompatibility. See [the QR report](PHASE1_QR_NETWORKING_20261201.md).

### Calendar, legacy navigation and native parity

The pharmacist and other-staff legacy Interests routes now resolve to the existing Talent Board, preserving relevant query/deep-link intent and removing duplicate navigation. No separate Interests implementation was introduced.

Personal-calendar corrections restore already imported busy intervals/conflicts when reopening an enabled connection and recheck permission after returning from device settings. Existing private busy import, eligible-work export, amendment/cancellation, duplicate prevention, recurring events, timezone/DST and account/logout contracts remain in the verification scope. Appointment titles/details remain private.

Membership application lists and review dialogs now clear stale pharmacy/account state immediately. Delayed reads, stale decisions and outdated classification previews cannot act on a replacement account, pharmacy or application. The existing posting purchase, leave, cancellation, attendance and notification paths were reviewed through targeted native parity controls. Broader visual parity and full page/action acceptance remain Phase 3 work. See [calendar and parity evidence](PHASE1_CALENDAR_PARITY_20261201.md).

## Original CI regressions

The starting `d8c6bcda` run had 11 successful workflows and two failed workflows. Those original failed results are retained as failures; local corrections do not retroactively make them green.

| Original failure | Correction and verification |
| --- | --- |
| Shared Core run `46565567657`, backend job `142363492503`: foundation dependency test | Moved the synthetic recovery fixture unchanged from `core` into the existing `testing` package and updated its three imports. The original guard and 36 related PostgreSQL ownership/recovery checks pass. No compatibility exception or architecture assertion changed. |
| Native run `46565567834`, Android job `142363492915`: restart lost saved-purchase deep link | A Kotlin MainActivity config plugin retains an incoming VIEW intent before forwarding it to React/Expo, so startup can read the correct initial URL. Installed SDK template/idempotence checks pass; the original restart journey and assertions are unchanged. |
| Same native run, iOS job `142363493292`: enrollment alert observation timeout | The screenshot and hierarchy showed the required alert already visible. Maestro spent 32.320 seconds inspecting background SafariViewService during a 30-second assertion. Isolated simulator setup now stops only the two bootstrap Safari bundles after URL consent and before the app journey, checking actual process absence. Original enrollment assertions, timeouts and native commands are unchanged. |

The strict original billing workflow ownership/cycle test passed at the starting candidate and is included in the final integrated PostgreSQL cohort. The runtime source ledger was regenerated; allowed cycles and ownership guards were not relaxed. Final import inspection reports **132 module edges, 66 delayed edges, zero direct mutual pairs and zero new unapproved cycles**. The 36 existing combined cyclic edges remain inventoried rather than being described as a cycle-free runtime.

Detailed Android and iOS diagnosis is in [Android startup](PHASE1_ANDROID_STARTUP_20261201.md) and [iOS bootstrap](PHASE1_IOS_BOOTSTRAP_20261201.md).

## Executed verification

All people, pharmacies and policy amounts in these tests are synthetic. PostgreSQL runs use a disposable local database, real migrations and `fsync=on`. Counts below overlap and must not be summed into a unique-test total. The integrated PostgreSQL run executed at `f477c620`; the final `cd3aaa9a` correction changes only the native incoming-link screen and its regression. Backend and Shared Core source are unchanged. The final combined mobile run and TypeScript check include that correction. Later native-test-only commits add the explicit post-invoice transitions described below; application, backend and Shared Core behavior is unchanged.

| Cohort | Observed result |
| --- | --- |
| Integrated PostgreSQL attendance, QR, existing kiosk/PIN/breaks, canonical applications, calendar/logout, native fixture controls, strict billing and foundation dependency checks | **178 passed, zero skips**, 132.840 seconds |
| Final integrated mobile screen, protected retry store, existing clock/QR/auth, legacy route, membership review and Android plugin controls | **139 passed, zero skips**, 5.161 seconds |
| Final focused GPS component/capture controls, including background and malformed responses | **25 passed, zero skips** |
| QR backend and preserved membership/lifecycle controls | **156 passed, zero skips** on the immutable lane source; includes real contention cases |
| Calendar PostgreSQL and logout controls | **30 passed, zero skips** |
| Calendar/routing contracts and broader targeted native parity | **63 passed** and **139 passed**, respectively; see lane report for scope |
| GPS plus existing attendance and strict billing lane | **82 passed, zero skips** |
| Native GPS/QR fixture positive and negative controls | **12 passed, zero skips** on PostgreSQL; these are server tests, not device evidence |
| Shared Core GPS, private evidence, QR and existing membership actions | **24 passed** across four files |
| Native TypeScript and Shared Core build | Passed |
| Targeted mobile ESLint | **Zero errors, 49 warnings**; warnings are recorded, not suppressed |
| Migration drift | No changes detected |
| Architecture boundaries, Shared Core ownership and package convergence | Passed; original guards and dependency manifests unchanged |
| Separate native invoice-transition shell controls | **4 passed, zero skips**; six failure cases prevent later journeys |
| Original native acceptance config, Package C config, engine config, new GPS config, new QR config, iOS bootstrap controls | **36 / 15 / 6 / 2 / 4 / 9 passed** respectively; original assertions retained |

Losslessly compressed execution logs and source-file hashes are in `evidence/phase1-integrated-20261201/`. Targeted lint reports warnings separately; there are no lint-rule suppressions added by this work. Dependency installation initially picked up an unrelated runtime-global module through inherited `NODE_PATH`; using the repository's installed dependencies with that variable removed passed the existing security check, without changing a lockfile or bypassing the check.

Initial test failures were investigated and corrected: a duplicate-email test-factory argument, component-harness text projection/whitespace, and the real lifecycle/consent races described above. Two early PostgreSQL attempts could not reach a process in another execution namespace; the final runner starts PostgreSQL and Django together. Expected rollback and simulated mail-failure traces inside passing negative tests are retained in the logs. PostgreSQL-only tests can be skipped by the separate SQLite CI invocation; every PostgreSQL cohort claimed here ran with zero skips.

## Installed evidence and remaining obligations

The published candidate's mandatory native CI remains the source of installed Android/iOS screenshots and final runtime outcomes. New stages run **after** the original invoice verification and, on iOS, after the actual PDF share-sheet verifier. No old native flow was deleted, optionalized or given a longer assertion timeout. Retained installed evidence established that the PDF sheet and invoice detail remain open after proof. Separate new transitions close them through observed OS and app controls before GPS starts. The unchanged original iOS PDF test is selected explicitly first, followed by the invoice database verifier, then a separately selected dismissal test. Android retains its chooser proof and database verifier before one Back action and the existing Back to invoices control. See [the transition evidence report](PHASE1_IOS_SHARE_TRANSITION_20261201.md). These transitions still need the new installed run; shell controls prove ordering and failure propagation, not native interaction.

The GPS stage requires the booking/history screen and then either a complete canonical simulator clock-in/out pair, or an explicit mocked-location refusal with no mutation. The second outcome is **negative native evidence** and cannot certify positive GPS clocking. Permission, timeout, inaccuracy and outside-area failures cannot silently qualify as a pass. Seeded history has `MANAGER` provenance and is not represented as device GPS evidence.

The QR stage requires the actual own-code display, camera view, targeted-invitation screen/result and pharmacy-application screen/result. Simulator token links enter the same resolution path, but they do **not** prove optical decoding by a physical camera. Server verification checks both pending consent states, both canonical notifications and unchanged bookings/financial records.

Remaining physical-device obligations include real pharmacy location accuracy, approximate/precise permissions on Android/iOS, denied/revoked permission recovery, permission-sheet/AppState timing, app/background/network interruption and optical scanning between two devices. A simulator pass does not remove those obligations or approve GPS activation thresholds.

## Next phase

The six owner decisions remain explicitly unresolved. [PHASE2_OWNER_DECISIONS_20261201.md](PHASE2_OWNER_DECISIONS_20261201.md) updates the original card to reflect that posting-purchase and leave-balance engines now exist, while preserving their unapproved commercial/authoritative inputs. GPS configuration is recorded separately as an operational activation question.

After the six decisions are approved, implement only the agreed policy and verify it independently. Full cumulative review of all 18 milestones and 379 answers, complete web/Expo parity, Windows kiosk/native hardware, UI/accessibility polish, real providers/staging, deployment/rollback and commercial pilot readiness remains **Phase 3**. This Phase 1 evidence does not declare that review complete.
