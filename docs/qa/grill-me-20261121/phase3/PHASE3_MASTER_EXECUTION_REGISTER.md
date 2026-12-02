# Phase 3 master execution register

## Source and recovery boundary

- Package A / PR 279: `5caa191befb3c66bf08d99a98f4a941d1c735bb2`.
- Package B / PR 280: `f3496d2f0acd4ef89edf6661ce0cbeff53a5a982`.
- Package C / PR 281: `3b33d6a6154ca0e4a10f70ac6431d2f306fec53c`.
- Baseline C source tree: `210efa199a0f3f61145d54d5a4181e404531a17e`.
- GitHub comparison identified A as the A/B merge base and B as the B/C merge base. Each successor is zero behind its predecessor.
- The prior engineering handover reports examining 63 worktrees and 79 branch tips, matching 5,640 tracked entries, and leaving no further ready implementation unpublished at that point. This is historical handover evidence. The original engineering workspace is not mounted in the present environment; post-handover local edits and retained historical worktrees cannot be independently inspected. This acceptance work starts from a separate clean clone.
- M14 queued booking reminder authorization and the accompanying tests are already present. Do not recreate the correction.

## Initial exact-source gate

At the baseline, 12 of 13 hosted PR workflows concluded successfully. Native Full QA failed on both installed platforms; the results do not certify changes made after the baseline. Evidence: [PR checks](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/281/checks), [native run](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46656051009).

| Lane | Initial scope | Evidence status |
|---|---|---|
| Decision authority | Owner precedence, catalogue and saved answer join, known prior audit errors | Pinned source census; card-by-card and live-answers comparison open |
| Booking and finance | Disclosure, checkout, refunds, trial and fees | Source/test inspection; real provider acceptance open |
| Workforce | Optional payroll, leave, roster, attendance | Source/test inspection; rendered multi-role and hardware acceptance open |
| Design architecture and web | Route inventory and actual screens | Source inventory does not count as rendered evidence |
| Expo and kiosk UX | Native behavior, Hub fallback, kiosk | Source inspection started; installed/native and physical device work open |
| Security and privacy | Server-side role boundaries, retention and isolation | Initial source/contract evaluation; claims must reference executed controls or be labelled unresolved |
| Marketplace, talent and communication | Eligibility, lifecycle, authority, cross-platform use | Initial source/decision reconciliation |
| Controlled multi-account trial | Five fictional pharmacies, 35 synthetic accounts | Design only until exact release, operator authorization, synthetic provenance and outbound sandboxes are verified |
| Native and release engineering | Installed Android/iOS, migrations, staging, rollback | Exact failure artifacts established; baseline native acceptance open |
| Independent review | Review diffs and evidence separate from authorship | Required for each candidate fix before publication |

## Decision order and release boundary

Apply latest explicit owner authorization, then complete saved answer notes, then earlier decided requirements, then non-binding engineering recommendations. Never classify a missing piece of evidence as a missing implementation. Keep source, hosted CI, rendered UX, physical devices, staging, providers, pilot and production verdicts separate. No merge, deployment, production interaction, or staging trial is authorized by this register.

## First implementation batch

Three independently reviewed corrections: iOS Maestro GPS permission materialization; marketplace enquiry replay binding to the requested listing; Expo accepted-shift invoice loads with independent recovery. No owner policy, deployment, notification recipient, migration, money or provider configuration changes. Preserve M14.

Local results for the changed source:
- 58 native harness Python controls passed.
- 30 Django marketplace and native fixture tests passed using hermetic SQLite.
- 12 PostgreSQL tests passed on a disposable loopback PostgreSQL server: marketplace replay and concurrency, plus native location server fixture.
- 45 Expo finance component/default tests and Expo TypeScript completed successfully, with no device behavior implied.
- Clean mobile dependency install passed after disabling host-global module resolution. The original attempt resolved unrelated preinstalled host modules, rather than copies from the app dependency tree. No project guard was removed or altered.

The successor must still run hosted CI and installed Android/iOS. Seeded browser testing, full 430-card source/test dispositions, complete viewport/role/platform states, staging/operator preflight and hardware/provider acceptance remain open. This is a reviewed first checkpoint, not full Phase 3 sign-off.

## Candidate reconciliation and targeted browser retest

The separate published Phase 3 candidate `1bf9cce3aa9f9887b24a0eba4b98fe512be8c373` added a bounded Android test-emulator invoice transport preflight. It does not certify an installed Android run. The local combined baseline `f5cd96c194901604ec52ed49080ee46f74847460` (tree `eef943cf533465cfcdab530198bb823b6d194f83`) preserves that candidate and merges the two subsequent Package C commits through `59685a8dc36acbcc31b11e03dbc820966ae92274` without file conflicts. The Package C changes preserve the original dates during pending reduced-date confirmation and clarify referee privacy. This integration baseline is local only; hosted results on either parent are not combined-source acceptance.

At published `1bf9cce`, the original seeded Chromium run was 8/10; ratings and the signed referee questionnaire failed after Chrome reported `Page crashed`. Both exact journeys passed on targeted rerun (2/2). This is not a clean 10/10 rerun or evidence for the later integration baseline. All 38 Expo active-shift component tests passed locally on the combined baseline, including the action to book original dates while reduced-date consent is pending.

The next booking decision verification separates the worker's non-reserving offer acceptance from the manager's final assignment. Confirmed assignment protection, internal roster semantics and actual payment boundaries must be verified independently before publishing that change.

## Published Phase 3 QA reference and browser limits

The owner approved a temporary **draft QA PR**. [PR #283](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/283) tracks the separate Phase 3 branch against Package C, not main. Published ref `6c8cec4ad508867e355b7a196937bfc8fc5f5ee7`, tree `c5745f23a307e11cd40884ffd3d081b7cb3c619c`, adds the independently reviewed notification privacy correction. On this exact tree, 108 focused PostgreSQL shift-action and notification tests passed with no skips. The preceding combined tree passed 66 PostgreSQL posted-booking/safety/concurrency tests.

The native QA label has queued [installed Android/iOS run 46772231205](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46772231205) on the published head. The native workflow cancels older runs on the same ref. Do not push partially reviewed work to this branch merely to refresh checks or conflate this run with the next candidate.

Local full seeded Chromium at exact tree `c5745f23` did not establish acceptance: all 10 cases were marked failed in a run with repeated page/renderer crashes and a final navigation abort. An earlier attempt at predecessor source also failed to start Next due to missing dependencies in the archived checkout; its retry had renderer crashes. Preserve the original 8/10 plus 2/2 targeted result on the older tree as historical, not as a claim for the current candidate. Three separate targeted rendered shift-board cases and seven targeted leave Chromium cases passed on the respective reviewed fixes. Hosted browser tests and actual states beyond those scopes remain open.
