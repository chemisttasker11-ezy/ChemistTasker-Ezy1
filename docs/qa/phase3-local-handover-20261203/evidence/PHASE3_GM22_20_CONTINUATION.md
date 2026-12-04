# Phase 3 individual alerts and remaining acceptance

> Historical checkpoint. The cumulative [publication handover](../README.md) records later results and current dispositions.

The clean local candidate is `925a0d3c82e739f0aef03907b7294c3278a32e0d` on `local/phase3-m14-occurrence-link`. It follows the initial per-notice change at `2a15a8c730368f4c1c0f1e89210848853c759095` and the earlier acceptance checkpoint at `4641e058f29170cbac69237730a87f61a8d80238`. [Previous closeout and acceptance receipts](PHASE3_CLOSEOUT_RESUMED.md)

## GM22-20

Users can choose in-app or email delivery by optional alert type in Vite Alert settings. Each channel can inherit its category setting, be explicitly on, or be explicitly off. The API retains its category contract and adds the configurable alert list and individual overrides. The migration adds a default-empty JSON field to existing per-account category rows. The delivery service reads the effective channels when it creates a receipt and rechecks queued email before handing it to the provider. Mandatory and app-only rules still apply. Hub mentions remain in-app, with email configurable.

The initial focused backend run recorded 36 passes, and the rebuilt Vite typecheck and all 26 Shared Core domain contract cases passed. The signed-in run on `2a15a8c7` saved an override and retained it after reloading, then hit a disposable SQLite write lock on the immediate reset. The trace also caught the empty selector label overlapping its prompt. The follow-up positions the label above the field, checks that layout in Playwright, and uses immediate transactions in the disposable browser settings. Initial backend log · [First signed-in run](2a15a8c7-alert-preferences-browser.log) · Exact follow-up backend · [Exact follow-up browser](925a0d3c-alert-preferences-browser.log)

## Full Isolated QA

An immutable copy of the Windows runner invoked the checked-in gate script on a disposable clone of `925a0d3c`. PostgreSQL used disk-backed container storage and the test process shared its private loopback for the guarded recovery fixtures. The runner SHA-256 is `C99759F90E14CB4F8697F3176EB682121ACC636D10C4963C0BE34CA783E45C94`. The exact run recorded `QA_SUITE=PASS` and `QA_WRAPPER_EXIT=0`. Cleanup found zero task containers and zero task networks. The earlier run passed JavaScript and was superseded during backend QA. Frozen runner · [Exact invocation](925a0d3c-full-isolated.log) · [Cleanup](925a0d3c-full-isolated-cleanup.log) · [Earlier invocation](2a15a8c7-full-isolated.log)

| Exact wrapper stage | Pass | Fail | Skip |
| --- | ---: | ---: | ---: |
| Shared Core | 1,118 | 0 | 0 |
| Vite | 623 | 0 | 0 |
| Next | 75 | 0 | 0 |
| Expo-side JavaScript | 1,403 | 0 | 0 |
| SQLite Django | 1,691 | 0 | 217 |
| PostgreSQL Django | 2,454 | 0 | 0 |
| Tauri and Rust | 5 | 0 | 0 |

From the evidence directory, run the frozen wrapper in Git Bash.

```bash
bash ./925a0d3c-full-isolated-runner.sh ../phase3-web-33d32617 925a0d3c82e739f0aef03907b7294c3278a32e0d 33d32617158f32a70077b20515c13c83b8244cea
```

The exact signed-in Chromium journey passed one case with zero skips or retries. It covers the selector layout, category controls, override persistence after reload, restoring category defaults and mandatory channel rules. The focused SQLite backend rerun passed 29 cases. The focused PostgreSQL rerun passed 23 cases, including a four-request race over a shared category row. The test preserved both kinds, independent channel overrides and the category default. [Browser receipt](925a0d3c-alert-preferences-browser.log) · Browser runner · SQLite receipt · [PostgreSQL receipt](925a0d3c-alert-preferences-postgres.log) · PostgreSQL runner

## Windows appearance and performance

The production Vite build from `925a0d3c` passed. All 24 Windows Chromium light and dark appearance comparisons passed at 390 and 1440 CSS pixels, with zero failures, skips or retries. All eight paired performance comparisons passed against `ed856931`, with six samples per variant. The maximum candidate median readiness was 1,486 ms, maximum median LCP was 796 ms and maximum CLS was 0.0243. Median API counts matched on all eight comparisons. The Active Shifts bundle increased by 656 gzip bytes and remained inside the established budget. Vite build · Appearance report · Paired performance

From the evidence directory in PowerShell, run the existing Windows gate.

```powershell
pwsh -NoProfile -File ./closeout-performance-windows.ps1 925a0d3c82e739f0aef03907b7294c3278a32e0d
```

## OpenAPI and prior acceptance evidence

The exact OpenAPI schema is byte-identical to `4641e058`, with 301 unique errors and 631 unique warnings at the existing baseline. Its SHA-256 is `03902E2FB8323F2D3D8DA043F191D78F7C54EC3C1E5651118369A1110F534193`. [Exact OpenAPI log](925a0d3c-openapi.log)

The previously accepted signed-in card, Pills and fee-free booking checks include the exact frozen GM15-47 version, retry behavior and M1 original dates during a pending reduction. The populated PostgreSQL restore checked 277 tables and the five expanded fixture families for cancellation replacement, referee requests, encrypted financial identity, append-only support history and personal-calendar consent and busy intervals. [Signed-in booking, agy comparison and populated restore](PHASE3_CLOSEOUT.md) · [Retained acceptance evidence](PHASE3_CLOSEOUT_RESUMED.md)

## Remaining answers

The register includes all 379 original answer IDs. This pass updates 115 dispositions and reduces the source-level holds from 167 to 53. Some of the updated rows retain narrower rendered or provider conditions. The five deferred owner decisions remain outside this run. Prior answer ledger · Remaining answer IDs

Overall sign-off needs criterion-level acceptance for the remaining web and backend journeys and the separately authorised installed-client, physical device and test-provider checks. The installed-client contract check needs the exact Expo revision carrying the reported manager acknowledgement for card, Pills and fee-free booking. Payment provider outcomes, configured email and push, credential provider behavior, GPS and physical kiosk and QR interactions still need their corresponding evidence. [Original sign-off handover](PHASE3_WEB_BACKEND_HANDOVER.md)

GM-23-15 has a confirmed combined-candidate gap. The exact local API registers the draft route. The two routes required by the separate Expo repeat-posting and named-pattern implementation are unregistered. Vite's existing description template and roster-slot duplication cover narrower actions. [Exact route resolver](925a0d3c-answer-posting-pattern-route.log) · [Separate Expo snapshot](ae7c5175-expo-focused.log)

| Follow-up evidence | Pass | Fail | Skip |
| --- | ---: | ---: | ---: |
| [Chat, marketplace scope and intern publication](925a0d3c-answer-chat-marketplace-intern.log) | 183 | 0 | 1 |
| [Enrolment, pharmacy Hub eligibility and subscriptions](925a0d3c-answer-enrolment-hubs.log) | 127 | 0 | 0 |
| [Moderation, calendar and foundation administration](925a0d3c-answer-moderation-calendar.log) | 106 | 0 | 6 |
| [Pharmacy and membership authority](925a0d3c-answer-pharmacy-authority.log) | 143 | 0 | 2 |
| [Settlement and posted-work lifecycle](925a0d3c-answer-settlement-lifecycle.log) | 113 | 0 | 18 |
| [Shift visibility, pricing and Hub email](925a0d3c-answer-shift-visibility.log) | 59 | 0 | 0 |
| [Offline availability, ID disposal and request replay](925a0d3c-answer-native-runtime.log) | 84 | 0 | 19 |
| [Attendance and correction scopes on disposable SQLite](925a0d3c-answer-attendance-sqlite.log) | 32 | 0 | 2 |
| [Signed QR, kiosk pairing and worker PIN fixture](925a0d3c-answer-attendance-legacy-fixture.log) | 45 | 0 | 0 |
| [PIN eligibility and cover terms on disposable PostgreSQL](925a0d3c-answer-attendance-postgres.log) | 74 | 0 | 0 |

The board moderation run used a disposable owner fixture with verified publication authority. The older fixture omitted that requirement. Two optional Windows runs stopped during the receipt migration replay, which passed in the exact PostgreSQL wrapper. Cleanup verified that the follow-up test containers and allocated browser listeners were gone. [Older board receipt](2a15a8c7-answer-chat-marketplace-intern.log) · [Exact PostgreSQL wrapper](925a0d3c-full-isolated.log) · [Follow-up cleanup](925a0d3c-follow-up-cleanup.log)

## Expo

The exact QA wrapper includes the Expo-side JavaScript suite. Installed Android and iOS acceptance remains separate. The previously verified published native snapshot was `ae7c51753e19c6a54a7ac633fa17ea669a24bc44`. The owner reported a later remote fix for the shared booking acknowledgement. This local continuation uses the earlier Expo source evidence and exact local JavaScript results. [Published source record](PHASE3_SIGNOFF_CONTINUATION.md)

