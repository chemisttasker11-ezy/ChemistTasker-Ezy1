# Published browser execution and bounded repairs — 2026-12-01

This record preserves the actual published-source results and separately reviewed local corrections. The corrected browser journeys still require fresh hosted execution.

## Source and execution boundary

The runs below used published head `33d32617158f32a70077b20515c13c83b8244cea`, tree `265c60638086e2fdc98e0406fc2f2ad88b4cce53`, attempt 1. Browser job checkout logs and artifact `gitCommit` metadata identify that head directly. The lint job checked out PR merge `629eb6beb4a7f0f975d9e0b167e3a6c5f60fb802`; independently fetched Git metadata proves its complete tree equals the published tree. Earlier failures on `16dfed7d` and `fab57231` remain historical failures, separate from these executions.

## Completed frontend gates

| Workflow / job | Actual result and scope |
| --- | --- |
| [Frontend E2E 46634649015 / ordinary Vite 142597839194](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46634649015/job/142597839194) | 240 passed, 38 intentional companion skips; 278 unique case IDs, no retries or flakes. |
| [Same run / Windows appearance 142597839301](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46634649015/job/142597839301) | Final unchanged comparator: 24 passed, zero skips/retries/flakes. Earlier reference preparation of 24 main, six dark and 12 navigation captures is separate. |
| [Same run / live Next 142597839624](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46634649015/job/142597839624) | Next login command: 22 passed, one intentional Vite-only skip. Separate real Vite-to-Next navigation: one passed, retry zero; dashboard API data is intercepted. The final HTML contains only that later navigation command. |
| [Runner Smoke 46634648964 / login 142597837681](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46634648964/job/142597837681) | One empty-submission smoke passed on its first attempt, with intercepted auth endpoints. |
| [Static/Mobile Lint 46634649314 / 142597839429](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46634649314/job/142597839429) | Passed: zero errors, 80 retained warnings. |

The 38 ordinary-suite skips are exactly 24 Windows appearance cases, ten separately registered seeded cases, three Next-only smoke cases and one live Next case. They are not seeded passes. Wiring job `142597839151` and the four proposal-only Shift Centre captures in job `142597838864` also succeeded; proposal capture is not the final appearance comparator.

Appearance provenance was checked against fixed source `82bdd4c1c2bda55204a7a10141bd16cd02e284b3`, tree `cdb7a238b45b48078ec74cd9e8a6eb1e811fc9d4`, the reviewed navigation source `16dfed7d3b98104a84003f7517a8aa2661dd2a98`, its before/after blobs, and the original appearance-spec SHA-256 `aeadc4fd9afcab0169282e40b74f4d5831479f1bd94e28d5b0b7a900121716a5`. All 42 retained reference PNG hashes were independently reproduced. All 12 phone hashes remain identical between this job's dark and navigation preparation receipts.

The separately uploaded initial-main archive predates the approved four-image chat overlay; its two chat phone images therefore differ from the later prepared baseline. Those later chat phone hashes match the pinned reviewed manifest and PNG bytes. Historical cross-run PNG byte identity is also not claimed: two independent immutable-main phone captures differ from the earlier `fab` capture by 47 and 151 pixels. Their bytes are preserved within the current preparation, and the unchanged final comparator passed. No candidate actual image, threshold change or retry was used to resolve those differences.

## Authenticated and seeded results

[Runner Smoke job 142597837194](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46634648964/job/142597837194) finished with **failure**, not cancellation. Its original Docker-authenticated command passed **three cases, zero skips/flakes**, each on its first attempt, against a clean checkout of the published head. This remains a separate command and report from the seeded suite.

The seeded command ran all **ten cases: four passed, six failed, zero skipped/flaky**, each with retry zero. It finished in 17.2 minutes; the workflow concluded at 11:41:37 UTC before its job budget expired. A longer job budget does not address these failures.

| Seeded case | Result | Evidence or first failed operation |
| --- | --- | --- |
| Marketplace enquiry and immutable agreed terms | Timed out | Exact label selector never resolved the visible buying-context dropdown; no enquiry POST occurred. |
| Marketplace withdrawal and relist | Passed | Real seller UI and backend, retained audience/version/idempotency and committed-stock refusal controls. |
| Internal transfer and receiving-manager authority | Timed out | Exact label selector never resolved the visible destination dropdown in the trolley article; no transfer POST occurred. |
| Availability hours, date off, review and reload | Passed | Existing seeded worker; actual UI and backend persistence. |
| Alert preferences and mandatory channels | Failed | `uncheck()` required an immediate controlled-checkbox state change before the successful PATCH acknowledgement arrived. |
| First-pair ratings and private pharmacy block | Timed out | Search-response wait in the public board after both rating creations and their replay responses; private-block/cancel/confirm/unblock and later preservation checks were not reached. |
| Signed questionnaire submission | Timed out | Next showed the invalid-link state before a signed context GET; full submission/replay journey did not execute. |
| Signed decline on phone | Failed | Signed context GET returned the expected 200 response without account cookies, but the UI remained loading. |
| Original seeded login/candidate profiles | Passed | Real Next login, return destination and Django candidate profiles. |
| Original Next public-board filters/ranking | Passed | Real browser/Next route with API-intercepted board data; not a Django ranking transaction. |

The real Docker-to-host private manifest read and preliminary refusal checks were reached in M13. They do not establish completion of either signed business journey. Raw artifacts containing synthetic signed capabilities remain local.

## Narrow corrections and verification

**M9 — `b94f3f4fd50c4abcf17b8e4225c127208f7b440f`.** Both actual accessibility snapshots contain the exact intended combobox names and pharmacy options. The wrapped HTML labels also contain their select-option text, which the locked Playwright label-text engine includes in exact label matching. Two selectors now use `getByRole('combobox', { name: <same caption>, exact: true })`; the receiving control stays scoped to the exact trolley article. An exact reverse-substitution check restores the entire original spec. All option labels, mutation calls, amounts, stock/authority assertions, timeouts and retry behavior remain unchanged. Syntax checking passed and existing Playwright discovery reports all three cases. No local browser rerun is claimed. Independent source/trace/receipt review found no blocker.

**M14 — `b1059fddc20437b31c6bcc1440551a9666773cd3`.** Explicit pre-state checks and one click replace `uncheck()` / `check()`. The existing exact PATCH status/body, resulting checkbox state, reload persistence, mandatory-channel, hub and restoration checks remain intact. Independent trace inspection confirms the original immediate checkbox check failed at 205510.396 ms, before the PATCH response at 205540.116 ms; that response was 200 and the intended off-state was recorded. This preserves the application's existing server-acknowledged controlled state. Syntax/diff checks passed; independent source review found no blocker. Corrected browser execution is still required.

**M7 — `49865297b6c378f42b183e086833f2ce74b15534`.** Vite's shared filter sidebar received only its local state setter, leaving the public board's server query unchanged after the actual search-field fill. The correction mirrors the existing Next boundary by forwarding filter changes to the parent callback outside state updaters. The original ratings/private-block browser spec is byte-identical. The same actual-component test harness, `node --test src/pages/m4PublicDiscovery.test.mjs`, ran 13 controls against the old source: 11 passed and two failed. On the correction, all 13 passed with zero skips. Vite `tsc -p tsconfig.app.json --noEmit` exited zero. Independent source and evidence review found no blocker; no new browser pass is inferred.

**M13 — `258d597b4227aec8cdad65b56ee9b6df341a7aba`.** Captured Next Flight data and the installed Next 16.4.6 router implementation show the signed dynamic segment reaching the wrapper in URI-encoded form. Two Next referee wrappers now decode one bounded URI layer before the unchanged shared token validator. Malformed, double-encoded and overlong values, or values with escaped path separators, still cause no request; UUID links retain the invited-account guard. The common component also clears the abandoned busy guard in its existing effect cleanup, allowing a new read after effect replay while its existing request counter invalidates old responses. No browser spec, proxy, canonical API validator or test harness changed. Eight added actual-wrapper controls join the existing 28: the old production source ran 36 with 29 passes and seven failures; the corrected source passed all 36 with zero skips. Next typecheck exited zero. Independent source/negative-control review found no blocker. These compiled wrapper controls use isolated rendering, HTTP and session ports; they do not establish actual signed browser submission, replay or decline acceptance.

## Retained evidence

Browser artifacts and their raw job log remain under `/tmp/ct-33d32617-browser-artifacts`; small source/validation receipts are under `hosted-33d32617-review`. Correction receipts are retained in `/tmp/ct-ratings-filter-evidence`, `/tmp/ct-33d-referee-evidence` and `hosted-33d32617-root`, with the M13 raw controls in `/tmp/ct-33d-referee-{red,green,next-typecheck}.log`. No raw artifact or signed URL is committed here.

| Evidence | SHA-256 |
| --- | --- |
| Authenticated/seeded ZIP, artifact `15483157130` | `62982d408b963cce817f6b687ed13959b78126974ccf42c3715e4195e05d7504` |
| Complete failed job log | `82185947ba813d8a4e8ab9f097116951c257186fda0fee52dce6b87afc27f2c8` |
| Authenticated/seeded per-case validation receipt | `c40e0c7de34b877cc84c53b19515eb2cecadb921ac4fc8a7cedaf6b6a6c02448` |
| Ordinary Vite ZIP, artifact `15481039027` | `4b03e435ade71c43befd00730dbb9323af0ea51e553e55b36de8b1d6e6866180` |
| Windows appearance ZIP, artifact `15481029037` | `13865dd89856ac10ab0bad796f8a1ce58e89893d77a5a88060b65a6000a486d1` |
| Separate live Next ZIP, artifact `15480138054` | `4e39eb5def6a5b72b820ca2717a372738cfc459bb8b0a00281a5f263e5aa3746` |
| Completed frontend independent review receipt | `1f2fab9c5e10491ea0aa6245be67ca315bcaa83fdb9ed192427cc39b738deab8` |
| M9 local syntax/discovery and exact-diff receipt | `f8119d9e0e0cffc478d83dd125ba83629d368045ccf65548b87e5a83336d9925` |
| M9 trace binding receipt | `8c7db6a65324bb11ad2ec9e699ff6dda1619c7c4ec486e47aea513ff3e05914c` |
| M14 trace/source review receipt | `bfa388f34497fd3210132ba2cdb10bc146a36c8ff519baba97f5a053abca96dd` |
| M7 frozen source and exact red/green/typecheck receipt | `373ad91c4888a4e574e0a4fa0e006e5753fb6387a20abf2cfa8da01000843f7f` |
| M13 frozen source, trace and red/green/typecheck receipt | `22f265b705f33bddb0e1b0c67ad1eee8c7e84af3be7ab7243f488a26f7650a67` |
| M13 installed Next route-parameter proof | `4872cb0b7ac2be64f00f4e51d35f9e6ded3b08f94bdd286581185b287d535f82` |

Fresh hosted execution must pass the original three authenticated cases and all ten seeded cases on the integrated corrections. Local discovery, compiled controls and partial journey steps are not substitutes for that gate. These synthetic browser runs do not establish physical-device, external-provider, production-data or staging-deployment acceptance.
