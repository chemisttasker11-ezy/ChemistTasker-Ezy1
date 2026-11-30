# Browser skip audit and seeded acceptance wiring — 30 November 2026

## Exact historical result

At published head `de785c8cf043197617a9a0458d481d1f75acb520`, the functional
[browser job](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46378625718/job/141712080889)
reported **213 passed, 30 skipped**. This is not evidence that every retained browser
journey executed. The 30 skips break down as follows.

| Cases | Exact names / parameter expansion | Skip reason | Same-head execution evidence |
| --- | --- | --- | --- |
| 24 | In `frontend-appearance.spec.mjs`: `{screen} {mode} {width}px keeps its appearance`, for each screen `invoices`, `invoice-review`, `pharmacy-overview`, `pharmacy-settings`, `chat`, `shift-filters`; each mode `light`, `dark`; each width `390`, `1440`. All 6 × 2 × 2 combinations. | `process.platform !== 'win32'`; Windows baselines require the Windows appearance suite. | [Windows job 141712080831](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46378625718/job/141712080831): 24 reference captures and 24 candidate comparisons passed. |
| 1 | `real Vite dashboard logo navigates to running Next public home` (`frontend-next-live.spec.mjs`) | Requires `CT_RUN_LIVE_NEXT=1` and `EXPECTED_NEXT_ORIGIN`, supplied by the live Next job. | [Live Next job 141712080813](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46378625718/job/141712080813): the case passed. |
| 1 | `login as A restores A drafts after logout; login as B shows none of them` | `frontend-smoke.spec.mjs` hub-login group requires `PLAYWRIGHT_PORT=3000` because the hub is served by Next. | Same live Next job: passed in the 22-pass public-login cohort. |
| 1 | `login with reaction-only hub access cannot open a post or comment composer` | Same Next hub-login environment separation. | Same live Next job: passed. |
| 1 | `cross-tab login drops A's identity and draft while the check is slow and after it fails` | Same Next hub-login environment separation. | Same live Next job: passed. |
| 1 | `seeded Next login preserves the return destination and real candidate work profiles` | Requires `CT_RUN_SEEDED_STACK=1` and a disposable Django/Next/Vite stack. No launcher/workflow supplied these at that head. | **Retained A+B gap; no same-head browser execution evidence.** |
| 1 | `Next public board preserves server ranking and sends organisation, search, role and urgency filters` | Requires `CT_RUN_SEEDED_STACK=1` and a live isolated Next app. No launcher/workflow supplied these at that head. | **Retained A+B gap; no same-head browser execution evidence.** |

The separate Next public-login cohort had one intentional inverse-environment skip:
`real Vite login announces account change to an already-open tab`, which runs in the
ordinary Vite cohort. It is not an additional uncovered case among the 30 above.

None of these 30 cases is held Package C or an external provider obligation. The
[authenticated Docker job 141712081462](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46378625865/job/141712081462)
passed three different session/invoice cases. Those results do not substitute for the
two dormant candidate/public-board cases.

## Bounded correction

The new `npm run test:e2e:seeded` command reuses the existing authenticated stack and
its guarded seed. Its dedicated Playwright config selects exactly the original two
cases, requires their seeded gate to be enabled, and uses one worker with no retries.
The runner supplies ephemeral credentials and free loopback ports. The hosted
`authenticated-web` job invokes it after the existing three-case acceptance step and
uploads both seeded reports and failure artifacts. The initial wiring retained the
original two test bodies and assertions.

The additive candidate fixture uses the existing disposable database, email capture,
and settings checks. It creates only synthetic users/work. Its real API validation
checks current-role skills, contact/CV redaction, pre-reveal privacy, explicit reveal,
and the one active seeded post. The existing seed still refuses a populated database;
the helper also refuses non-test settings. No production/provider configuration is
changed.

## Initial local evidence and required hosted follow-through

- JavaScript syntax checks and dedicated Playwright discovery passed: **exactly two
  cases in one file**, with the original names above.
- The local explicit-Python stack completed its 420-migration disposable database.
  Its first seed attempt correctly rejected invalid pharmacist-only rate fields on a
  student fixture. The fixture was corrected to use the existing student model rules.
- Against that disposable database, the corrected fixture and actual owner API calls
  passed interest/current-role serialization, hidden counter-offer, explicit reveal,
  active-board identity, non-test-settings refusal, and populated-database refusal.
  This is backend fixture evidence, not a browser pass.
- At that checkpoint, local full browser execution was **not claimed**. Docker is absent; the system
  Chromium launcher points to a missing binary; the ordinary Playwright browser CDN
  download returns HTTP 403. No network bypass or assertion/skip relaxation was used.
- Final acceptance requires the new fixed-head hosted step to report **two passed,
  zero skipped**. Until that actual result exists, the two retained browser journeys
  remain unaccepted even though their execution path is now wired.

## First enabled hosted result and exact badge assertion correction

At published head `4196e8a8604e7a63b9771740faf03af5c4b2bcea`,
[authenticated/seeded job 141726249439](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46382969557/job/141726249439)
passed its three original authenticated cases, installed Chromium, and executed both
seeded cases: **one passed, one failed, zero skipped**. The public-board ordering/filter
case passed. The candidate case passed actual login, return destination, pharmacy scope,
HttpOnly refresh cookie, current-role API skill assertions, and the student-profile
dialog; it then failed looking for the obsolete literal `ID verified`.

The current shared badge component renders `Photo ID` with an accessible verified-state
name, rather than that old literal. Both dormant lookups now require the exact visible
accessible badge `Photo ID: Verified. Photo ID checked against their name.`. Both actual
API projections also explicitly assert `{code: 'ID', state: 'verified'}`. The original
role, stale-skill exclusion, privacy, session, reveal, and experience assertions remain.
No product verification rule or fixture evidence is changed, and an unverified Photo ID
label cannot satisfy these assertions. A new fixed-head hosted **two-pass, zero-skip**
result is still required after this correction.

## Second enabled hosted result and matching correction

At published `cf70bb3a0c85c9defe5731d9307daf176c12b76c`,
[authenticated/seeded job 141743386530](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46388093629/job/141743386530)
passed the three original authenticated cases. The seeded journey passed both
corrected identity checks and the private-profile state, then failed at the retained
`Reveal offer` assertion. The actual fixture response contained a same-worker
whole-shift private interest and a slotted offer. Each client's private presentation
matcher required an exact slot and incorrectly displayed `Review offer`, while the
existing review action and backend correctly found the whole-shift interest.

Source `23d422475647337846a7a6134c78673bc8e5f355` aligns Vite and Expo presentation
with the canonical review matcher. It prefers an exact same-worker slot and falls
back only to that worker's whole-shift interest; a slotless request only matches the
whole-shift interest. Six added cases fail on the original source and pass on the
fix. All original seeded assertions, the privacy boundary and the public-board case
remain unchanged. Full details and source-specific client evidence are in
`CONTINUATION_ACCEPTANCE_FIXES_20261130.md`.

The local runtime blocker was resolved using the exact official Chrome Headless
Shell 153.0.8010.12 build locked by Playwright and its official FFmpeg runtime. The
guarded Python stack then completed the **unchanged two-case seeded suite: two
passed, zero failed/skipped**, including the actual reveal POST returning HTTP 200.
No repository runtime fallback, mock, skip or assertion relaxation was introduced.
This is complete local browser evidence on the correction; it does not change the
published `cf70bb3a` result of **one passed, one failed, zero skipped**. The next
published candidate still requires its own hosted two-pass result.

The same-head `cf70bb3a` environment skip reconciliation is also complete: the
[Vite functional job](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46388093721/job/141743387256)
passed 213 of 243 discovered cases and skipped the same 30 listed above. The
[Windows job](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46388093721/job/141743386872)
passed all 24 actual candidate appearance comparisons with unchanged tolerances and
the approved references. Its separate 24 reference captures are not additional
candidate comparisons. The
[live Next job](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46388093721/job/141743387283)
passed the 22-case cohort with its one expected inverse Vite-only skip and separately
passed the actual Vite-to-Next navigation case. Those alternate-job results account
for 28 of the ordinary Vite skips; the two seeded cases retain the precise failure
and correction status above.
