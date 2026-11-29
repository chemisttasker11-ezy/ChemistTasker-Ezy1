# Grill Me: Codex handover package (29 November 2026)

This folder holds every step of the Grill Me work: the owner's answers, the final plan and its decisions, the build and review handovers, the research, and the status of the first four milestone candidates. **Start with [CODEX_HANDOVER.md](CODEX_HANDOVER.md)**: it stands on its own and says what to do next.

The owner approved committing these documents for this PR only (they were local `playground/` notes). They were copied as they were, except that personal emails, account names and the Windows home folder were replaced with placeholders such as `<owner-home>` and `<owner-account-B>`. No passwords, tokens or secrets are included; where a note names a test password it names the variable, not the value. **Local paths (`C:\dev\worktrees\...`, `<owner-home>\...`, `playground\...`) refer to the owner's machine** and do not exist in the cloud.

## Branch and PR

- Base: `integration/grill-20261124` at `7dd48c6b` (PR #270, not merged). It is 57+ commits of the 15 Grill Me build branches on `main` = `1f00f6b4`.
- This branch `grill/codex-handover-20261129` stacks on it:
  1. `Grill M14: alerts foundation candidate`: finished.
  2. `Grill M1: posted booking candidate`: **in progress at packaging time** (see below).
  3. `Grill M2: sign-in first slice candidate`: finished (native Expo evidence still to capture locally).
  4. `Grill M3: PIN and kiosk first slice candidate`: **in progress at packaging time** (see below).
  5. This documentation commit.
  6. Three merge commits bringing in the local-only grill docs branches `grill-answers-launch`, `grill-answers-gm01` and `grill-answers-gm02` (cut from the PR #267 docs line `f0389924`; 23, 26 and 24 commits that were in neither `main` nor the integration branch). With them comes the whole PR #267 docs line: `docs/qa/grill-me-20261121/` (question docs, `areas/`, `OWNER_GRILL.md`, `ENGINEERING_BACKLOG.md`, `POST_GRILL_LIST.md`) and the root `GLOSSARY.md`. They hold **no code**. `OWNER_DECISION_LEDGER.md` was resolved to the integration branch version, which already holds every row they add in its later form (the one older row it replaces is GM02-Q21 "never block sending", narrowed by the owner on 24 Nov to group and chain shifts, plus GM02-Q21-R1). `ENGINEERING_BACKLOG.md` keeps both the GM-01 and GM-02 sections those branches appended. The `build/*` and `fix/bl*` grill build branches are already in the integration branch and are not repeated here.
- Each candidate commit is that candidate's source change against `baseline.tar` (= `7dd48c6b`), applied in the order m14, m1, m2, m3. Only `shared-core/src/api.ts` was changed by more than one candidate (M14, M1, M2); it merged with no conflict. Migrations are linear: `client_profile` 0095-0097 and `billing` 0006-0008 (M1), `notifications` 0006 (M14).
- Left out of the code commits: build output (`frontend_web/dist-kiosk/`), the Tauri CLI's line-ending-only rewrites (`src-tauri/Cargo.toml`, `src-tauri/gen/schemas/*.json`), fixtures, logs, `node_modules`, screenshots. `M2_TWO_FACTOR_ROLLOUT.md` is under `milestones/` here instead of the repo root.

### In progress at packaging time

The owner asked for the push before every milestone finished.

- **M1** was still running its broad PostgreSQL triage (labels `billing shifts workforce talent client_profile`, candidate against a baseline run of the same labels) on the disposable PostgreSQL service, plus an agy web visual review whose report had not arrived. The committed source is the M1 tree as it was at packaging time (78 changes), including the fee-per-booking fix, the suspension scope change and the M14 event producers. `milestones/M1_STATUS.md` is its status at that moment.
- **M3** was waiting on the kiosk acceptance release build (`run-tauri.mjs build --no-bundle`), on restoring the Tauri files the CLI rewrote, and on the agy Expo web-export evidence. `milestones/M3_STATUS.md` still has the placeholders `RELEASE_RESULT`, `TAURI_RESTORE` and `EXPO_EVIDENCE` for those. The agy Expo report that had arrived is `milestones/agy-reports/m3-visual-expo.txt`.

A later commit can replace both snapshots and status files.

## Timeline

| Date (2026, Brisbane) | Step | Where |
|---|---|---|
| 21 Nov | The Grill Me questions: 27 areas (GM-01 to GM-27) of "what the code does today" and owner questions. PR #267 (`docs/qa/grill-me-20261121`); merged into this branch through the three answer branches. | `research/areas/`, `research/GLOSSARY.md` |
| 22-24 Nov | Owner answers recorded on the local docs branches `grill-answers-launch` (LAUNCH-01), `grill-answers-gm01` (GM-01) and `grill-answers-gm02` (GM-02), with the owner decision ledger and engineering backlog. | `../OWNER_DECISION_LEDGER.md`, `../ENGINEERING_BACKLOG.md`, `../POST_GRILL_LIST.md`, `../areas/` |
| 24 Nov | 15 build branches from the first answers, written by Codex, reviewed by Claude; review-fix sessions; open calls; Codex session handover; session D checkpoint; GM-02 handover. | `working-notes/GRILL_BUILD_HANDOVER_2026-11-24.md`, `GRILL_REVIEW_FIX_SESSIONS_2026-11-24.md`, `GRILL_OPEN_CALLS_2026-11-24.md`, `GRILL_CODEX_SESSION_HANDOVER_2026-11-24.md`, `GRILL_SESSION_D_CHECKPOINT_2026-11-24.md`, `GM02_HANDOVER_2026-11-24.md`, `research/ledgers/` |
| 25 Nov | All 15 branches joined on `integration/grill-20261124` at `a0b8d01e`; identity re-check (URLs, Celery, migrations, OpenAPI, API replay) unchanged. | `working-notes/GRILL_MORNING_REPORT_2026-11-25.md` |
| 26 Nov | Post-handover review of the work after the 24 Nov handover, and its fixes. | `working-notes/GRILL_POST_HANDOVER_REVIEW_2026-11-26.md` |
| 26 Nov | Owner answer parts 1-4: all 379 answers; per-part analysis reports and cross-checks. | `research/answers-all-379.txt`, `research/report-*.md`, `research/my-crosscheck*.md`, `working-notes/GRILL_PART1_EFFECT_AND_PLAN_2026-11-26.md` |
| 26 Nov | Final plan: the four distinctions, effect by area, decisions 1-70, milestones M1-M18 and waves; developer handover. | `plan/GRILL_FINAL_PLAN_2026-11-26.md`, `plan/GRILL_DEVELOPER_HANDOVER_2026-11-26.md` |
| 27 Nov | Independent review of the plan and corrections (gate evidence corrected: `a0b8d01e`, PostgreSQL 2,796 tests with the same 27 failures as `main`). Integration moved on to `7dd48c6b`. | `plan/GRILL_DEVELOPER_HANDOVER_2026-11-26.md` (corrected 27 Nov) |
| 29 Nov | Owner confirmations: decisions 1, 2, 10, 13, 14, 17, 35, 46, 54, 59; approval to build M1 and M14 in parallel, then M2 and M3 first slices. | `plan/GRILL_FINAL_PLAN_2026-11-26.md` section 5, `milestones/SCOPE.md` |
| 29 Nov | Codex built the M1, M14, M2 and M3 candidates on `7dd48c6b` as separate source copies; Claude handover for the gate sessions. | `milestones/CLAUDE_HANDOVER_2026-11-29.md` |
| 29 Nov | One Claude session per milestone reran the gates, fixed what they found (small fixes by hand, larger ones by Codex and reviewed), and collected agy visual evidence. | `milestones/M14_STATUS.md`, `M14_FINDINGS_FOR_M1.md`, `M14_REMINDER_SLICE.md`, `M1_STATUS.md`, `M2_STATUS.md`, `M2_HANDOVER_2026-11-29.md`, `M3_STATUS.md`, `milestones/agy-reports/` |
| 29 Nov | This package: candidates committed in order, cheap gates on the combined tree, documents, Codex handover. | this folder, `CODEX_HANDOVER.md` |

## Contents

- `CODEX_HANDOVER.md`: the main document for the online Codex agent.
- `plan/`: the final plan (decisions 1-70, milestones M1-M18) and the developer handover.
- `working-notes/`: build, review and session handovers from 24-26 Nov.
- `research/`: all 379 answers (`answers-all-379.txt`), analysis reports A-E with cross-checks, the 27 area write-ups (`areas/GM-*.md`), the build ledgers and the glossary.
- `milestones/`: the 29 Nov scope, Claude handover, status file per milestone, M14's findings for M1 and its reminder slice proposal, M2's handover and two-factor rollout note, the four source manifests (`*-source-manifest.tsv`, made by `source-manifest.py` against `baseline.tar`), and the agy visual review reports (`agy-reports/`; screenshots stay on the owner's machine).

Left out on purpose: logs, fixtures, seed scripts, local launchers, screenshots, `baseline.tar`, the 1.4 MB `OWNER_GRILL.html`, the raw agy and Codex run folders, and the `m2-a11y-*.log` raw logs (summarised in `CODEX_HANDOVER.md`).
