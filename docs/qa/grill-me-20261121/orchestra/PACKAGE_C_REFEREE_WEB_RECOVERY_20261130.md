# Package C referee web recovery — 30 November 2026

Scope: actual Vite and Next referee questionnaire/decline wrappers, canonical browser identity transport, shared draft presentation and the existing native referee client. Focused implementation with Light Senior Review; this is not final M17 acceptance.

Original unpublished commit `c85ad2ad9f9b15984e3119892d7d8bfd1f319742` was unavailable in the recovered repository. This slice reconstructs its documented behavior against the canonical context/POST contract. The old 82-control result belongs to that unavailable source and is not reused as evidence for this patch.

## Changes and authority

Both browser wrappers now render one shared questionnaire. Candidate name, applied role, invited-referee name and OPEN/SUBMITTED/DECLINED state come from the canonical request context. Query-string identity hints are ignored. The signed email capability uses anonymous transport; an app UUID requires the current invited account and CSRF. Wrong-account recovery uses canonical sign-out, then the exact validated login destination.

The old decline pages submitted immediately on mount. The new decline entry performs a read and requires an explicit review and confirmation before its POST. The questionnaire validates the shared nineteen response fields, then requires a separate confirmation. Native, Vite and Next reuse the existing native draft-field/validation model through shared-core; native retains its existing behavior and import facade.

Every operation is scoped to the mounted token/account/email/session. Browser fetch rechecks the operation ticket after CSRF resolves, preventing an old account's delayed bootstrap from issuing a POST. A lost acknowledgement freezes the exact payload/action. An OPEN read cannot unlock or replace it; only same-response retry, a terminal read, definitive validation refusal or loss of authority resolves it. Permission errors erase private context and answers. No response is automatically queued or submitted on reconnect.

## Executed evidence

Isolated Node 22.23.5 with locked dependencies and no global `NODE_PATH`:

| Check | Result |
| --- | --- |
| New complete browser suite against original wrappers | EXPECTED RED: all 24 failed; missing canonical GET, invited-account controls and explicit confirmation were observed |
| Actual Vite/Next wrapper + form + canonical browser operation/HTTP/context parser suite | PASS: 24 / 24, zero skipped |
| Existing actual native referee suite after shared-model extraction | PASS: 22 / 22, zero skipped |
| Existing canonical referee transport/context suite | PASS: 17 / 17 |
| Shared build, Vite app TypeScript, Next TypeScript, Expo TypeScript | PASS |
| Patch whitespace | PASS |

The new browser harness replaces UI rendering, network and session ports; it runs actual route wrappers, shared TSX, canonical browser operations, HTTP engine, finite context parser and draft model. Cases cover anonymous signed capabilities, authenticated UUID/CSRF, invalid tokens and contexts, all response fields, duplicate clicks, explicit decline, validation/refusal, unknown-write replay, terminal reconciliation, focus/offline recovery, current-account changes, late callbacks and the CSRF-to-POST account race. The suite is registered in hosted Shared Core Consolidation and isolated QA.

Next initially resolved an old installed shared-core copy and correctly failed to find the new exports. Rebinding it to this exact built shared-core source made the same typecheck pass; no declaration or test bypass was added.

Full integrated backend/email/notification/browser/native acceptance remains the integration lead's cumulative gate. This patch does not claim physical-device, live email delivery or hosted browser execution.
# Canonical mutation acknowledgement follow-up

Independent integration review found that a late decline can receive HTTP 200 with canonical state `SUBMITTED` when the reference was completed elsewhere. Both browser and native forms previously inferred `DECLINED` from the button pressed. The shared browser and native mutation operations now validate the returned canonical context and require a terminal state. Each form renders that returned state; a late decline which returns `SUBMITTED` says the request was already answered. Missing, malformed or `OPEN` acknowledgements retain the exact unresolved response for manual status recovery or identical replay.

Six new actual wrapper/screen tests failed against the prior implementation (late-decline and incomplete-acknowledgement scenarios on Vite, Next and native). The corrected cohort passes 52/52: 28 browser wrapper tests and 24 native screen tests. The 17 shared referee transport tests and shared, Vite, Next and Expo TypeScript checks pass. Existing success fixtures now carry the canonical context returned by the integrated backend, rather than an empty object.

The subsequent complete shared-core run exposed one additional older browser identity transport fixture which still returned an empty acknowledgement. It now supplies the actual canonical terminal context and additionally asserts the returned submission/decline states while preserving every path, credentials and bearer-isolation assertion. The full suite, including the subsequent public newcomer recovery, passes **888 tests in 117 files** with two workers. This is source-specific shared-core evidence, not cumulative package acceptance.

