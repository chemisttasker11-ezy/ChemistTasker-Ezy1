# Package C acceptance recovery — 1 December 2026

## Candidate identity and scope

This increment starts from published C `76407f0cf346ab3c1653000c68e4824b81aced21`,
which contains current B `f3496d2f0acd4ef89edf6661ce0cbeff53a5a982` and A
`5caa191befb3c66bf08d99a98f4a941d1c735bb2`. All existing ancestry is retained.
The reviewed local application snapshot is
`09e5852a1f1ff7fdb1f6fb7c78fb96fd2db9f123`. Its first published correction is
`122373156634b4ba0ec309bf20a4166eef00022a`, tree
`8f92730f5f63d37a80501aabf275074606816727`. The generated-ledger, validation
registration, kiosk-fixture and native-focus follow-ups below are additionally
included. Each publication must
verify the resulting remote tree and advance only the existing C branch without force.

The old C source has 11 successful workflows and two failed workflows. The
corrections below address its actual backend and native failures, plus a visible
status-area overlap found in the failing iOS artifact. This is a source and
local verification record. Fresh hosted acceptance belongs to the resulting
published source and is recorded in PR #281; earlier results are not transferred.

## Corrections and preserved requirements

| Area | Failure evidence and correction | Preserved boundary |
| --- | --- | --- |
| Referee submission | Job `141991586141` returned the wrong historical duplicate response. Reproduction also found matching historical payloads incorrectly acknowledged without an exact request receipt. Only a resolved request in `SUBMITTED` state can now acknowledge an identical validated retry. | Current recipient, account, expiry, revocation, fingerprint, locking, exact payload, reminder and persistence checks remain intact. Existing historical duplicate test is unchanged. |
| Android renderer observation | Job `141990750728` completed the C and invoice journeys but its final buffer dump contained no renderer flag. Continuous serial-scoped tag capture now begins after clearing logcat and before launch; a live collector is required through both journeys and verifiers. | The compiled flag observer and strict verifier are unchanged. Missing, false or mixed evidence fails. Cleanup preserves the original failure status and backend/emulator diagnostics. The final diagnostic tail is a different file. |
| iOS credential entry | Job `141990751422` showed a populated email, empty password and required-fields error; no login POST occurred. Fixed native input IDs, real focus observations and the existing keyboard Next chain now precede password input in all three fresh iOS logins. | Enrollment remains mandatory, both waits remain 30 seconds, and exact referee UUID, account restoration, C financial comparison, invoice journey and system-share XCTest remain required. Android effective login commands are unchanged. |
| Offline notice | The same iOS image showed the offline notice under the clock and Dynamic Island. The existing root notice now adds the actual top safe inset to its content padding. | No navigation/provider restructuring, no healthy-state spacer, and no changes to message content, alert semantics, Review routing, side/bottom padding or underlying screen spacing. |

See [iOS investigation and pinned Maestro evidence](IOS_CREDENTIAL_FOCUS_RECOVERY_20261201.md).
The login input identifiers contain no credentials or bearer capability.
The seven existing C route screenshots are already retained in Maestro artifacts;
no screenshot upload change was needed. The invoice flow and system-share
assertion source remain byte-identical to the starting candidate.

## Initial executed local verification

Implementation lanes used isolated worktrees. The lead and separate reviewers
examined the actual diffs and failure artifacts before integration. Reviews
found no blocking issue within these corrections. The corrected cohorts in this
initial publication passed with zero skips; repeated and overlapping cohorts are
not added together. Later observed failures and their corrections are retained below.

| Cohort | Actual result |
| --- | --- |
| Referee regression on original source | 22 tests, four expected assertion failures: original historical message; matching old answer acknowledged without receipt; changed old answer message; open request adopting an old answer. |
| Corrected referee/request validation, recipient-lock races and log privacy | PostgreSQL 16.14 with `fsync=on`: 54 passed in 16.794 seconds; integrated-source repeat 54 passed in 15.044 seconds. Both servers stopped cleanly. |
| Native configuration and actual shell capture controls | 30 passed, including collector termination, retained output after simulated buffer eviction, missing/false/later-false rejection, failure diagnostics and original exit status. |
| Package C native configuration | 13 passed, including negative mutations removing focus, enrollment, exact UUID or required financial observations. |
| iOS bootstrap controls | Seven passed; application assertion failures are not silently retried. |
| Actual LoginScreen lifecycle and OfflineBanner components | 11 passed using the lockfile TypeScript 6.0.3 compiler: seven login and four notice controls. These are isolated component tests, not device execution. |
| Syntax and source checks | Both changed workflow documents and the C Maestro flow parse; staging script shell syntax and `git diff --check` pass. New notice tests are added to both existing mobile cohorts. |

The initial root component invocation lacked the harness's relative compiler
installation; supplying the exact existing lockfile compiler resolved this
environment error without changing product or test behavior. Common shell
controls use a test-only timeout shim because the same Python suite runs on
macOS before GNU coreutils setup; the enclosing subprocess deadlines still bind
those fake commands. Production runner limits are unchanged.

Original backend reproduction log SHA-256:
`e79a7930151752c3c5fd5f82ce545729741f32686224c58b0d112b6647459f35`.
Corrected backend lane log SHA-256:
`ed2f68a196b88726775ede1e411648992dd71bb600666ed8604b35aa28fde265`.

## Integration follow-up after first publication

The `12237315` architecture job `142144372538` passed the import-graph checks but
failed the exact generated runtime-ledger comparison. Local execution reproduced
that failure. Regenerating with the existing generator changes only two recorded
`users.navigation` import positions in `onboarding/referee_requests.py`:
331 to 335 and 343 to 347. Independent AST/diff review confirms that these are
the only scalar changes. The graph remains 132 module-level edges, 66 delayed
edges, zero direct cyclic edges and 36 combined cyclic edges. No graph allowance,
import edge or production behavior changed. The regenerated ledger check, strict
graph audit, 14 scanner controls, five dependency controls, architecture/package
audits and API-v1 audit/control all passed locally.

Skip reconciliation also found two existing subscription-cancellation PostgreSQL
controls outside the automatic PostgreSQL commands. Both passed against the
source-identical `12237315` application tree on PostgreSQL 16.14 with `fsync=on`,
zero skips and clean shutdown (4.726 seconds). The same existing module is now
added once to each of the Shared Core and Full Isolated PostgreSQL cohorts.
No previous label is removed or reordered, and live Stripe transport remains
forbidden by those fixtures. This gives the next candidate durable automatic
coverage instead of relying on another separately executed companion.

Results from `12237315` remain identified as intermediate evidence. The next
published source must complete fresh acceptance; the failed architecture job is
not relabelled as a hosted pass by the successful local correction.

The same intermediate candidate's full backend job `142144372587` subsequently
passed the historical referee/kernel cohort, pharmacy authorization, promoted
domains (including the new referee controls), and public-hub tests. It then
exposed a separate error in the previously unreached standalone kiosk pairing
fixture. The original ten-test module reproduced that error locally. An observer
calling the unchanged real notification service established the hidden cause:
the fixture did not create `notifications_alertevent`. The current authorization
query therefore raised a database error inside the atomic notification service,
rolling back the notification that the owner test expected.

The bounded correction changes only
`backend/attendance_tests/test_kiosk_pairing_code.py`: create the real alert-event,
push-preference and device-token tables, clean the selected schema in reverse
order without swallowing cleanup errors, and observe only the outbound Expo and
WebSocket transports. The real notification service, current-recipient checks,
preference/token reads, protected issuer-only code lookup and code consumption
remain exercised. Stronger existing-test assertions require the active issuer's
token only and the exact code-free notification destinations and payloads.
Production services, authorization and pairing behavior are unchanged.

The repaired ten-test module passed with zero skips. All fourteen existing
standalone Attendance/kiosk workflow commands then passed in separate disposable
processes, with zero skips in every cohort. Their separately reported test counts
were 16, 15, 13, 7, 10, 7, 25, 3, 36, 7, 4, 11, 5 and 1; these are not a new claim
of unique project-wide coverage. The intermediate hosted backend result remains
failed, and the next source must execute the full job, including the four later
steps skipped after this fixture failure.

The intermediate Android native job `142144373206` completed successfully. Its
actual retained log reports the Package C dispute/decline/account-scope/unchanged-
finance pass, invoice revision/PDF/captured-delivery pass, and
`ANDROID_PREALLOCATION_MITIGATION=PASS`. Independent artifact review found four
true runtime flag observations in the continuously captured file, with an empty
collector stderr and empty final ring-buffer tail. This confirms the retention
correction under the real longer journey. It is still an intermediate-source
result, not a pass for a later publication.

The intermediate iOS job `142144372315` compiled successfully, then failed the
initial email `focused: true` assertion before entering any credentials. The
fixed-ID tap completed; the actual screenshot shows the existing Email focus
ring and native keyboard, while all 123 hierarchy nodes report `focused: false`.
The initial source inspection established Maestro's syntax and XCUI `hasFocus`
propagation, but this execution disproved its suitability as a keyboard-focus
observation on this runtime. Enrollment, Package C, invoices and system share
were not reached in that job.

The replacement observation uses `TextField`'s existing native `onFocus`/`onBlur`
state, which already drives the displayed focus ring. A four-line optional
`focusedTestID` addition is enabled only for the two LoginScreen inputs. It
changes the native identifier on focus and restores the original identifier on
blur; it adds no focus state, synthetic event, credential exposure or
authentication behavior. All three iOS login sequences require focused email
identity and the actual email value, then Enter, focused password identity and
absence of focused email identity. The existing mandatory enrollment and share
requirements and timeouts remain intact. Android's entire workflow section,
effective 139-command C flow, invoice flow and native-share assertion source
remain unchanged by this correction.

The updated actual LoginScreen/TextField cohort passed ten tests; three relevant
cases first failed against the unchanged intermediate source. Common native
configuration passed 31 tests, C configuration 14 and iOS bootstrap seven, all
without skips. These controls verify real-event observation, blur reset, default
identifier behavior and preserved secure input/ref/callback semantics. Fresh
installed execution remains mandatory; local controls do not turn the failed
iOS run into a pass. The detailed [iOS investigation](IOS_CREDENTIAL_FOCUS_RECOVERY_20261201.md)
retains the screenshot, hierarchy and source limitations.

## Fresh acceptance and actual remaining work

The final candidate must complete all 13 existing applicable workflow groups.
The backend job must execute the eight application-test steps skipped after the
old failure. Android must pass its complete installed journey, C and invoice
server verification, and genuine renderer observation. iOS must pass common
and C journeys, invoice work and the separate system-share XCTest. Fresh
screenshots must be inspected. Actual visual acceptance of the corrected
status-area notice also remains required: none of the 12 Android or three iOS
PNGs retained from `12237315` displayed that notice. Its four component controls
verify inset calculation and healthy-state absence, but do not close this runtime
layout observation. The missing observation remains an explicit UI acceptance
item; no native-visual pass is inferred from a green component test.

The pre-existing bounded native journey does not establish every calendar
provider/recurrence/import/export action, every questionnaire/signed email-link
case, every cancellation action, physical-device behavior or actual external
delivery. Its exact scope remains [documented here](PACKAGE_C_NATIVE_FLOW_20261201.md).

Two approved-direction product engines remain unbuilt: leave balance/accrual
enforcement and FT/PT upfront posting purchase. Existing owner proposals identify
the missing rule/source/authority and price/unit/outcome decisions. Proprietor
gating, regional escalation, locum minimum and subscriber/day-fee interaction
also retain their documented questions. No default financial or leave policy
is invented by this correction. Configured providers, controlled staging and
physical Android/iPhone/kiosk acceptance remain separate obligations.

Older tracker HOLD labels and unrecovered-slice descriptions retain their
historical meaning. Current integrated source already contains recovered C
privacy wording, populated recovery fixtures and explicit server-provider
handover; do not duplicate them based on an old inventory. Neither inventory
integrity for 379 answers nor a green narrow cohort proves all 18 milestones
fully accepted. This increment does not merge main or deploy.
