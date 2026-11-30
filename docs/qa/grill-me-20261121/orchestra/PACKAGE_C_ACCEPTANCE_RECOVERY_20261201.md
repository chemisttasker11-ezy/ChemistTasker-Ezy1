# Package C acceptance recovery — 1 December 2026

## Candidate identity and scope

This increment starts from published C `76407f0cf346ab3c1653000c68e4824b81aced21`,
which contains current B `f3496d2f0acd4ef89edf6661ce0cbeff53a5a982` and A
`5caa191befb3c66bf08d99a98f4a941d1c735bb2`. All existing ancestry is retained.
The reviewed local application snapshot is
`09e5852a1f1ff7fdb1f6fb7c78fb96fd2db9f123`; the enclosing documentation increment
does not change its application or test source. Publication must verify the
resulting remote tree and advance only the existing C branch without force.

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
The two new product input IDs contain no credentials or bearer capability.
The seven existing C route screenshots are already retained in Maestro artifacts;
no screenshot upload change was needed. The invoice flow and system-share
assertion source remain byte-identical to the starting candidate.

## Executed local verification

Implementation lanes used isolated worktrees. The lead and separate reviewers
examined the actual diffs and failure artifacts before integration. Reviews
found no blocking issue within these corrections. All listed final cohorts
passed with zero skips; repeated and overlapping cohorts are not added together.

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

## Fresh acceptance and actual remaining work

The final candidate must complete all 13 existing applicable workflow groups.
The backend job must execute the eight application-test steps skipped after the
old failure. Android must pass its complete installed journey, C and invoice
server verification, and genuine renderer observation. iOS must pass common
and C journeys, invoice work and the separate system-share XCTest. Fresh
screenshots must be inspected, including the corrected status-area notice.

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
