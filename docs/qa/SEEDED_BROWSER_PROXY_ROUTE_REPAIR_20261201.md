# Seeded browser route and referee proxy repair

## Trigger, source and acceptance boundary

[Runner Smoke 46624229991, job 142561602085](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46624229991/job/142561602085)
tested published `fab572310716aa612ff058035295442371ef445b`, tree
`a3a6d3d8172fe9a4a0c55d1d718e6de45e006d00`. The three original authenticated
cases passed. The expanded seeded command encountered five individual response
wait timeouts before the job was cancelled. Its incomplete outcome, retained
artifacts and exact case boundaries are recorded in
[the published execution receipt](PUBLISHED_FAB_BROWSER_EXECUTION_20261201.md).

These repairs are local reviewed follow-ups, not a successful browser rerun.
No timeout, retry, skip, provider fixture, authority policy or expected business
outcome was relaxed. The affected real browser journeys remain required.

| Local source | Integrated source | Change |
| --- | --- | --- |
| `780301d17742b6788d220defbbee4d5257f3fd6a` | `80c05a57628b128e9f56830e5ad4357d6f1241a9` | M14 exact login/preferences response origins and development alerts redirect. |
| `6e94b582d4e929cbc10709eda46ae7e05d75980e` | `05d87db53351e71732656519f5355ce6fe95ccf9` | Bounded signed referee token transport through the Next proxy, with regression/refusal controls. |
| `945eef71c475f74bee2649c9b24bb2ea09a785e0` | `82527d64ee9d5905a72eb19fcd5f9602dddc5fdb` | M9, M7 and M13 exact Next/Vite route assertions and real-request paths. |

## Concrete causes and preserved behavior

**Login and API routing.** The retained M9 and M7 traces show Next returning
HTTP 200 from `/api/platform/users/login/`. The new specifications waited for
the different exact path `/api/v1/users/login/` until their case timers expired.
M9 stays on Next; its real reads, CSRF setup and mutation waits now use the
same `/api/platform` route as the application. M7's login uses that Next route,
then its existing role destination and `/api/v1` work remain on Vite. The
corrected login predicates also require the exact expected origin and method.

M13 retains the actual captured mail links. Questionnaire operations use Next's
`/api/platform` route. The existing development redirect sends the captured
`/onboarding/referee-reject/…` link to Vite, so its initial context and decline
use `/api/v1` at the Vite origin. Returning to the captured questionnaire link
returns to Next for terminal/replay controls. Explicit origin and decoded path
checks bind those transitions. The Next context's exact cache assertion is
`private, no-store`, matching the existing proxy response; private response
handling and no-store protection remain mandatory.

The real login, HTTP-200 response, HttpOnly cookie and selected-account checks
remain. Marketplace tests retain the fixed 125.00 AUD agreement against the
intervening 150.00 listing price, stock/version/replay controls and unrelated
manager denial. Ratings/privacy controls remain unchanged. Referee tests retain
all nineteen response fields, no Cookie/Authorization on signed requests,
unsigned-other-account 403, identical replay, changed-answer refusal, late
decline behavior, terminal reload and captured-link/manifest checks.

**Signed referee proxy.** Forward inspection exposed a separate application
defect before the interrupted browser case reached its questionnaire: the
generic proxy path filter rejected every colon, including the existing signed
referee token separators. A focused regression against unchanged `fab57231`
production source failed with 400 instead of the expected upstream 200.

The correction permits the existing shared referee token alphabet
`[A-Za-z0-9_:-]`, length 1–256, only in the token segment of
`onboarding/submit-reference/<token>/` and
`onboarding/referee-reject/<token>/`. This preserves legacy signed tokens as
well as current ones. Django remains responsible for signatures, expiry and
authorization. Other segments/routes, traversal, encoded separators,
overlength colon-bearing tokens and wrong origins remain refused. Header
forwarding, CSRF, body-size limits and upstream-error behavior are unchanged.

**M14 alerts route.** The existing development redirect list omitted `alerts`.
The actual failed trace stayed at Next's origin while loading the fallback
Vite page; a Vite source import returned 404 and the UI remained loading. The
repair adds only that development prefix and exact Next-login/Vite-preferences
waits. Production fallback routing and all preference body, mandatory-channel,
save, reload and restoration assertions remain unchanged. Recovery review
independently cleared this two-file delta.

## Focused execution evidence

All commands below ran locally against the frozen changed files. Compiled
controls and declaration discovery are not substitutes for browser execution.

| Command/control | Actual result |
| --- | --- |
| Before production change: `node --test --test-name-pattern 'canonical signed referee paths' lib/platform-proxy.test.mjs` | One regression ran and failed: 400 versus expected 200. No test was skipped. The production proxy was still byte-identical to `fab57231`. |
| `node --test lib/platform-proxy.test.mjs` after correction | Six passed, zero failures/skips. Covers signed GET/POST/decline, no injected credentials, unsafe paths, wrong origins, upstream refusal and the account-bound UUID cookie/CSRF contract. |
| `node --test lib/platform-proxy.test.mjs shared/referees/referees.test.mjs` | 34 passed, zero failures/skips, 6.329s: the six proxy controls plus 28 existing Vite/Next referee component controls. This repeats the six proxy controls and is not an additional unique-coverage total. |
| Actual spec login-predicate evaluation against retained Next URL/method/status evidence | The old predicates reject the observed 200 response; all three corrected predicates accept the exact route and reject wrong origin, path and method. M9/M7 inputs come from their traces; M13 uses that same recorded Next route because its own interrupted trace was not retained. This executes the actual JavaScript predicates only. |
| `node node_modules/typescript/bin/tsc --noEmit --incremental false` in Next | Exit zero, 14.727s; silent output is accompanied by an exit-status receipt. |
| Ordinary Playwright config, `--list` with the six registered seeded spec files | Ten declarations in six files, exit zero. No server or browser started. |
| Direct `--list` against the guarded seeded config without an allocated run port | Correctly refused with its existing instruction to use the seeded launcher. This initial command and error were retained. The guard was not altered or bypassed. |
| Root's M14 Next configuration controls | Before: two of three checks passed, alerts redirect failed (200 versus expected 307). After: all three passed. The existing Next helper omits filesystem/Proxy routes and drops explicit ports; the receipt retains that limitation and uses synthetic DNS origins. Actual browser port handoff remains unaccepted. |
| Root's integrated proxy check at `82527d64` | Six passed, zero skips. This is a separate repeated verification of the integrated source. |

The proxy tests were already selected by Shared Core and Full Isolated QA; no
new broad cohort or workflow was introduced. Existing browser case and job
timeouts remain unchanged. The source diff passed `git diff --check`.

## Retained hashes and review

Only concise receipts and hashes are public material. Complete logs, original
traces and local probe scripts remain local.

| Evidence | SHA-256 |
| --- | --- |
| Five-file M7/M9/M13/proxy diff against `fab57231` | `abdf25fbbf45013e8a763bf30da2b204082defd48355817ce33b40522fb1267c` |
| Immutable source/file manifest | `1eda9cc6c6dcdc9fd317993f9de858237ae8a3faab9369450da1daa97b1ba383` |
| Initial signed-token regression log | `f53078cbc55e221dc3f082c77032b50124644328ab19a8bfdcdc7d4163f1fc5a` |
| Corrected six-control proxy log | `bec56b50822c8f7383791607439ecb505823925d0c97691ebbaaf96e034919fe` |
| Existing referee plus proxy 34-control log | `09c78430344a4c3182a899600f6df2d772b30d6dd8e3614c65be9c97ce72c1d1` |
| Captured-route predicate receipt | `b9788819ffb5469ce39e57a3e3c18c43b16fa1425f719712aad027e1da8e7856` |
| Silent Next typecheck exit receipt | `0c5c0f52ce2d3cd0c5b08c6e0b92faf5aafbde37e30364536176d679985805c0` |
| Initial guarded discovery refusal | `14a2aa3081cb752831275036d13633a0a049573cfe4e8eeb4b009dc0e023b488` |
| Ten-case declaration discovery log | `3b1f03cfb16593aae84b02b1b69e61b00675cf975a841971461ff2ab056a8309` |
| M14 source/routing/review receipt | `cc880fbef8b3e6471635df05caf366b8a56818ba0ed98ffbbefe1b3361dd3d50` |
| Root's integrated six-control proxy log | `77fca5d48954656353c60a1a1444af5448f2f402f4ed71f85d5b140ef26e6264` |

Root and the CI reviewer independently reviewed the frozen five-file source and
the narrowly scoped signed-token exception without a blocker. The CI reviewer
also reproduced all five source hashes, the combined diff hash and the
red/six-pass/34-pass log hashes without rerunning the controls. Recovery cleared
M14. The completed ordinary frontend/lint evidence received a separate
independent source/hash/provenance review. These reviews do not waive the
unexecuted repaired browser journeys.

Current local capability was checked again: the system Chromium wrapper exits
127 because its actual executable is absent; pinned Playwright's Chromium
1243 executable is absent; no Chrome/Firefox alternative or Docker is installed.
The existing Python fallback can serve the synthetic backend but cannot supply
a browser. No new installation, mock-browser substitution, provider action or
remote write was attempted. Fresh hosted acceptance must complete all ten
seeded cases and retain the original three authenticated cases separately.
