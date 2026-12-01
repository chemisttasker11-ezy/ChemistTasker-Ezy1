# Published browser execution on fab57231

## Source and execution boundary

Published head: `fab572310716aa612ff058035295442371ef445b`.
Published tree: `a3a6d3d8172fe9a4a0c55d1d718e6de45e006d00`.
The observations below are from attempt 1 of the linked hosted workflows on
1 December 2026, through the runner's terminal result at 10:42:47 UTC. Frontend
E2E and lint passed. Runner Smoke was cancelled after five individual seeded
case failures; its expanded seeded acceptance is incomplete. The browser jobs
checked out that head directly. Static/mobile
lint checked out PR merge `458fc6b5c3888432427f70abb24122a2c25e21d2`;
independently retrieved immutable commit metadata proves its complete tree is
identical to the published tree. Its parents are
`f3496d2f0acd4ef89edf6661ce0cbeff53a5a982` and the published head.

Counts describe separate commands and are not added into a product-coverage
total. API-intercepted browser cases, real Django transactions and installed
native acceptance keep their distinct boundaries.

## Completed frontend and lint commands

| Job and required command | Observed result |
| --- | --- |
| [Ordinary Vite, 142561603208](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46624230148/job/142561603208): `npm test -- --grep-invert "real Next login hands off"` | 240 passed and 38 intentional companion skips; zero unexpected, flaky or retried cases. Report contains 278 unique case IDs. |
| [Windows appearance, 142561603220](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46624230148/job/142561603220): final `npm test -- frontend-appearance.spec.mjs --workers=2 --reporter=line,html,json` | All 24 required cases passed, zero skips, flaky results or retries; 48.184s. Reference capture counts are separate below. |
| [Live Next, 142561603069](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46624230148/job/142561603069): `npx playwright test frontend-smoke.spec.mjs --grep login --workers=1` | 22 passed and one intended Vite-only cross-tab companion skip, 1.1 minutes. Complete job log proves this cohort; the subsequent command overwrites the HTML report. |
| Same live Next job: `npm test -- frontend-next-live.spec.mjs --workers=1` | Separate real cross-origin Next/Vite handoff: one passed, 4.1s. The retained HTML report contains this one case and identifies the actual published checkout. |
| [Runner login smoke, 142561602841](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46624229991/job/142561602841): `npm run test:e2e` | One passed, zero failed, skipped, interrupted or flaky cases; one attempt. Actual login rendering and empty-submission refusal are the case's scope. Runner typecheck and discovery also passed. |
| [Static/mobile lint, 142561601873](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46624229881/job/142561601873) | Native-tab audit, frontend static wiring audit and mobile lint passed. Lint retained 80 warnings and zero errors. This is not installed-native execution. |
| [Wiring diagnostic, 142561602759](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46624230148/job/142561602759) | Completed successfully. Its artifact reports `origin/main` versus `HEAD`; it does not record a resolved baseline SHA, so it is not substituted for the pinned appearance provenance. |
| [Shift Centre proposal capture, 142561603212](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46624230148/job/142561603212) | Four proposal captures passed, 18.1s. This `--update-snapshots` command is distinct from the required unchanged 24-case comparison. |

The entire [Frontend E2E run 46624230148](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46624230148)
completed successfully. The [Static/Mobile Lint run 46624229881](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46624229881)
also completed successfully.

### Ordinary companion skips

The 38 skips are accounted for by the report, not omitted from its total:

| Companion selection | Skips in the ordinary Vite command |
| --- | ---: |
| Windows appearance | 24 |
| Seeded acceptance: two original plus eight new cases | 10 |
| Next-only cases in `frontend-smoke.spec.mjs` | 3 |
| Real cross-origin Next case | 1 |

All ten seeded titles and IDs match the six registered source specs. The eight
new skips are precisely marketplace (3), availability (1), alert preferences
(1), ratings/private block (1), and signed referee mail (2). Their presence in
this report is discovery/companion-selection evidence, not seeded execution.

## Independent appearance provenance

The initial main reference was captured from
`25ef200f0c32b2b6fc764a4d05a648b604038794`. The workflow applied the existing
reviewed chat, shift and cancellation references, then independently generated
six dark-shell and twelve desktop leave-navigation references from pinned
source `82bdd4c1c2bda55204a7a10141bd16cd02e284b3`, tree
`cdb7a238b45b48078ec74cd9e8a6eb1e811fc9d4`. Its recorded parent is
`823eef17c923f11494e24af638bfaf00ff2a4988`.

The navigation delta is bound to reviewed source
`16dfed7d3b98104a84003f7517a8aa2661dd2a98`, from navigation blob
`836162fc798498f7e3c07fe019a49a3e9b8f8c3e` to
`cc01a16d58da32adab98926861b6126f6c7a31df`. It is not derived from the
candidate's rendered actual images. Both reference receipts bind the exact
published candidate and tree. The original required appearance spec remains
SHA-256 `aeadc4fd9afcab0169282e40b74f4d5831479f1bd94e28d5b0b7a900121716a5`.

Independent artifact inspection checked all 36 previous/proposed/difference PNG
hashes for the twelve desktop references. Their recorded changed bounds remain
within the sidebar. All twelve recorded phone reference hashes equal the
previously reviewed `edb52d65` receipt. The final 24-case report separately
contains one passed, retry-zero result for every required desktop and phone
case. The 24 initial, 6 dark and 12 navigation capture passes are preparation
executions; they are not additional passes of the final comparator.

## Authenticated and seeded runner

The [authenticated-web job 142561602085](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46624229991/job/142561602085)
completed `npm run test:e2e:authenticated` successfully. Its actual report binds
clean checkout `fab57231`, exit zero and **three passed, zero failed, skipped,
interrupted or flaky cases**, each on its first attempt:

| Authenticated case | Reported duration |
| --- | ---: |
| Invoice preview, Save, immutable revisions, PDF and captured delivery | 34,488 ms |
| Owner pharmacy scope, cookie session, refresh protection and logout | 18,783 ms |
| Delegated manager confined to the assigned pharmacy | 10,727 ms |

The separate `npm run test:e2e:seeded` command began ten cases at 10:25:45 UTC.
Its terminal log preserves the following progression. It produced no final
seeded summary or HTML report; counts must not be invented from the command's
discovery line.

| Case, in execution order | Exact observed boundary |
| --- | --- |
| Alert preferences | Failed after its 120-second case timeout, waiting for login/preferences responses. |
| Availability | Ran between the second and third case markers, with no reported case failure. There is no terminal per-case report from which to claim an aggregate seeded pass count. |
| Marketplace enquiry and agreement | Failed after 180 seconds at the initial sign-in response wait. |
| Marketplace withdrawal/relist | Failed after 180 seconds at the initial sign-in response wait. |
| Marketplace receiving-manager transfer | Failed after 180 seconds at the initial sign-in response wait. |
| Ratings/private block | Failed after 180 seconds at the initial sign-in response wait. |
| Signed referee submission | Started at 10:40:36; remained active when the whole job was cancelled at 10:42:42. No completed business-journey result or trace was retained for this case. |
| Signed referee decline | Not reached in the log. |
| Original seeded login/candidate profile | Not reached in the log. |
| Original seeded public board | Not reached in the log. This case intercepts its board API and does not establish a real Django ranking transaction. |

The cancellation timing is consistent with the job's configured 30-minute
budget, after the individual failures; it is not classified as a budget-only
problem. All five failed-case traces,
screenshots and DOM contexts were retained. They show successful Next login
responses at `/api/platform/users/login/`, while the new specifications waited
for `/api/v1/users/login/`. M9 already displayed the authenticated marketplace;
M7 reached the Vite origin and received authenticated `/api/v1/users/me/` 200.
M14 also exposed a separate missing development redirect for the Vite-owned
alerts page. Its observed 401s preceded successful login; no post-login
identity refusal is inferred from them.

For the interrupted referee case, the log reaches the private manifest HTTP
refusal and then opens the login page. Because the immutable spec performs its
file/mode/run/origin and HTTP-refusal assertions before that navigation, this is
bounded source-order evidence that those preliminary steps completed. It does
not establish questionnaire submission, replay or decline acceptance. The
source-bound corrections and local controls are recorded in
[the separate repair receipt](SEEDED_BROWSER_PROXY_ROUTE_REPAIR_20261201.md).
Fresh hosted execution of all ten cases remains required.

## Retained evidence and limits

Complete raw logs and downloaded artifacts remain local. Every ZIP below was
verified against GitHub's artifact SHA-256 before extraction. No raw runtime
logs or synthetic signed capabilities are included in this document.

| Artifact ID and name | ZIP SHA-256 |
| --- | --- |
| 15473813763, `vite-playwright-artifacts` | `1965a5529b80dad7144c95e8b97dd0dcc413e7bb6a4252714fcb7c1fa616c06a` |
| 15475301377, `vite-appearance-artifacts` | `a8bea457d52f5a5497ec998e1fd7701bf49da7c8a9689a9009cbcef69b2290a1` |
| 15473768607, `approved-main-appearance-reference` | `f3b2a06ea33d71ade50a8bb36136bf4f659ff19869366f89eb42f448d433e050` |
| 15474906779, `vite-next-live-artifacts` | `3aaaa0fecacf71121b48170017479938bc1add6c20ce682cb1db3070e3421533` |
| 15474057391, `e2e-runner-proof` | `d8237919d06970f9af3777a4d9f0925e363e8f2efa7e558fb6f959516528361e` |
| 15472549482, `frontend-main-vs-pr160-wiring` | `583b12becc536936fc76be4ee80896e01bfa925e7256e7f9c8bbaab4ea62e07a` |
| 15474901756, `shift-centre-proposed-windows-baselines` | `a2078d9355f85894463dc0e1bb6a65fbeccd5c2bc365b7552cc700c6e8f51f12` |
| 15479176594, `authenticated-web-proof` | `11f0f84d6e7528aaafdcc8b1227542735126fc6389fc24ba717e3b94bd970e7e` |

| Local evidence | SHA-256 |
| --- | --- |
| Ordinary Vite complete log | `2f5372945adf4c16ccb36678e7876b09af1c33aba73fd6835782c64324bddf0a` |
| Windows complete log, original CRLF preserved | `0559f7d66d572c144fabc7b31b6d146b27c28ee0e95ff049a129951001791830` |
| Live Next complete log | `df578bdf5d8507248f4fcd06990274937a56616adfa06770b086979a8e712b5f` |
| Runner login smoke complete log | `3f5c05f855982515c8f25858ec9637b6949800c989d2221955fa30564bd8c2c0` |
| Static/mobile lint complete log | `1acaf13991cd1509ce4ef3df7a02b43aeffb30340822ace156ee559968ab3a65` |
| Wiring diagnostic complete log | `a9df9a472f4203f039e288ebff7a3001336f3f31e6d0da640e8a507599d0e78e` |
| Proposal capture complete log, original CRLF preserved | `94caddd9d74922dfaa13d9bad8be7d2b77155c0eac2e635874c393da7f59bde3` |
| Independent frontend artifact validation receipt | `3309898f4469d6b5870d60e44bc256a90b369b90df053e38e5e47061d75a0945` |
| Published seeded source/title map | `cf7c95cdd86393171061f94a20ccfa0cc6f054ee46edd453b90039ba4ada24b7` |
| Lint merge/source identity receipt | `c4917f749aedb8f270acd97c1894caed7473518855a35ce4940e7f154da46433` |
| Cancelled authenticated/seeded job complete log | `6a9510667f2156555b1a68b157e16c0561ecad6f3c2be0bca96b8c3edce84b4f` |
| Authenticated/seeded artifact inspection receipt | `a030d73738ef61550b4f7f15540ded36d404dcfd30827668ef16e5bb689ce2de` |

The last ZIP and its extraction are retained under a separate temporary volume
because the workspace was nearly full. A small source/hash/path receipt locates
them; no original source, dependency or evidence was deleted for this review.

These source-bound executions do not establish real provider credentials or
transactions, deployment/private-file recovery, physical-device operation,
store release, or acceptance of unexecuted role and offline scenarios. Native
and backend workflows retain their separate reviewers and evidence.
