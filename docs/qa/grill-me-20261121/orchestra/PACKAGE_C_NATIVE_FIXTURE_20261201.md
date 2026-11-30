# Package C native fixture and server verification

Source base: `45ca226a3`. This is the fixture checkpoint for the bounded C
installed-app journey; it is not Android or iOS runtime acceptance.

The helper requires `APP_ENV=test`, the existing
`core.native_smoke_settings` setting and captured local-memory email. It also
requires the existing `native-smoke@example.test` worker and Native Pharmacy A
created by the native/invoice fixture. Production settings, external email and
other identities are refused before any C data is written.

The disposable data consists of one cancelled booking with separate frozen
original and replacement windows (30 and 15 unpaid break minutes), one invited
login account, a separate candidate without a usable password and one fixed
UUID reference request. No invitation is sent. No refund, payment, credit,
invoice or calendar consent is created by this helper.

The installed-app flow must record an actual dispute with the exact expected
message and support-only evidence, switch through canonical logout/login,
return to the exact request UUID and explicitly decline. The server verifier
requires those terminal writes, rechecks the original/replacement history,
proves the other account receives no candidate/cancellation data and proves
private support evidence is absent from ordinary history. Exact row-count and
SHA-256 fingerprints of billing, invoicing, worker finance, Pills, cancellation
credit and escalation financial models must remain equal before the separate
invoice acceptance journey begins.

## Focused local evidence

`testing.test_package_c_native_fixture` passed all seven controls on both
PostgreSQL 16.14 (1.694 seconds) and the SQLite contract settings used as the
native settings base (1.389 seconds). The positive control uses the actual login,
dispute and decline APIs and executes post-commit callbacks. Negative controls
reject a seed without the required actions, incorrect submitted content, a
missing decline, a new financial record, invalid fixture environments and
wrong-account reads/writes. HTTP provider access is forbidden in these tests.

The existing robust reminder-queue callback logged an unavailable local Redis
transport while the terminal decline and notification-producer execution
completed. These results do not assert captured or external notification delivery. No production reminder
behavior was changed or bypassed.

Installed Android/iOS route and permission proof remains pending the subsequent
Maestro-flow checkpoint and hosted exact-head native acceptance. Full calendar
import/export, full questionnaire submission, signed anonymous links, all
cancellation decisions, live providers and physical-device behavior remain
outside this bounded addition.
