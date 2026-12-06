# Senior backend review — ChemistTasker Figma mirror, full pass at branch tip 567ff208

**Reviewer role:** Senior backend reviewer (Front Package Step 2) · **Date:** 2026-12-02 (AEST)
**Scope:** the whole full-pass — all 226 screens (P01–P49 public, W1–W62 web, M1–M115 mobile), the Step 1 completeness check, the tip-delta builds, the black-fill repair, and the Step 2 review wave now running.
**Branch / head:** `phase3/acceptance-20261202`, tip `567ff2081726161590b4cc8e980d64bd5a6a3992` (PR #283).
**Method:** read-only. This review reads the build/audit/repair reports and the evidence they cite. No repository code was touched, no code was run, no build/test/install, no git or package-manager command was issued, and the local clone at `~/workspace/chemisttasker-figma-build/repo` was not used for anything in this review. No secret value is printed anywhere in this report.

## 1. Reports read

| Report | What it covers | Evidence it gives for "Figma only" |
|---|---|---|
| `completeness-report.md` | Step 1 coverage check: 222 Figma screens vs 543 code screens at the tip | Code read via GitHub reviewed read tools only; route-index CSV at the tip byte-identical to the locked head; **no Figma edits, no code changes, no merges, no deploys, no comments** (its §0 header) |
| `delta-567ff208.md` | Tip move 6c8cec4a → 567ff208, 148 files, per-screen Figma impact | Computed read-only via GitHub reviewed read tools; "no merge, no deploy, no Figma edit, no code change" (§1 header). Its §2 lists the upstream code changes in the two tip commits — see §4 below for why those are not Figma-pass changes |
| `build-missing-screens.md` | Build of M112–M115 (4 missing mobile screens) | Sources read via GitHub reviewed reads only, "No local-clone use"; changes are Figma node ids (55:1470, 56:1350, 57:1382, 58:1401) on page "03 — Mobile screens"; `state-wave3.json` / `locked-head.json` NOT edited |
| `rework-m112-ratings-history.md` | M112 reworked to Ratings history | Sources read at 567ff208 via GitHub; edits are Figma node `55:1470` only; state files NOT edited |
| `tip-update-copy.md` | Copy panels/callouts on 14 screens (W7, W13, W17, W28, W55, M2, M7, M12, M16, M24, M29, M78, M97, M109) | Source of truth is the delta only, "the local clone was NOT used"; all changes are new Figma panels/callouts with node ids (63:1519 … 63:3010); state files NOT edited |
| `tip-update-p14-m47.md` | P14 Report listing + M47 Scheduled widening | Code verified live via GitHub reviewed reads at 567ff208; changes are Figma nodes in the Public file (51:577 …) and Dashboard file (63:3014 …); state files NOT edited |
| `tip-update-postshift-rolelock.md` | Locked-role state on W30 + M83 | Code verified at 567ff208 via GitHub reviewed reads before editing; changes are Figma frames 63:2960–63:2965 + SPEC NOTE annotations; "Files NOT touched: state-wave3.json, locked-head.json, any other screen, no new tokens/variables" |
| `tip-update-preview-copy.md` | ShiftBoardPreview empty copy on W30 + M83 | Code cross-checked at 567ff208 via GitHub reviewed reads; changes are Figma frames 66:1539–66:2977; state files NOT touched |
| `tip-update-shiftsboard.md` | ShiftsBoard paged empty states + Filters on W35, W36, M106 | Code cross-checked at 567ff208 via GitHub reviewed reads; changes are Figma frames 63:3023–63:3245; state files NOT edited |
| `black-fill-audit.md` | Root-cause audit of the dead `VariableID:3:x` bindings | Read-only audit: live Figma reads + static mock re-execution of the Wave-3 build scripts against a mock Figma API; "no Figma edits made" |
| `repair-black-fill-web.md` | Rebind of 997 dead bindings on W1–W62 | Scripted rebind via `use_figma` against the Dashboard + Mobile file only; Public file not touched; state files NOT edited |
| `repair-black-fill-mobile-a.md` | Rebind of 831 dead bindings on M1–M57 | Scripted rebind via `use_figma`; mock re-execution + live rebind; Public file untouched; state files untouched |
| `repair-black-fill-mobile-b.md` | Rebind of 886 dead bindings on M58–M111 (+ verify-only M112–M115) | Scripted rebind via `use_figma`; Public file never called; state files not edited |

## 2. What every change in the pass actually was

Across all thirteen reports, every change falls into exactly one of these categories, and none of them is a repository change:

1. **Figma node creation/editing** — new frames, text nodes, panels, callouts and SPEC NOTE annotations inside the two Figma files (Public `vEWO5rnUbT3nrjBQsH99TY`, Dashboard + Mobile `v27mvg0NQIkUEWwxCAz7jG`), applied through `use_figma` plugin calls. Node ids are recorded per report (see table above).
2. **Figma variable re-binding** — the black-fill repair rebound dead paints to variables already present in the Dashboard + Mobile file, resolved **by name** (`color/bg/page` 2:119, `color/bg/surface` 2:120, `color/text/primary` 2:127, `color/text/secondary` 2:128, `color/text/muted` 2:129, `color/border/default` 2:132). No variable, token, colour or component-set definition was created or altered in either file; no new tokens/variables were added by any builder.
3. **Read-only code reads** — every code reference in the pass was obtained through GitHub reviewed read tools (`get_file_contents`, `list_commits`, `pull_request_read`, `search_code`) at the locked heads. Several reports state explicitly that the local clone was not used at all.
4. **Local working artefacts** — the build/repair/verification scripts (`tip-build-*.js`, `repair-web-*.js`, `repair-mock/*.js`, `tip-*.js`, `tip-dumps/`, `tip-shots/`, `repair-web-shots/`, `repair-shots-mobile-b/`) live under `~/workspace/chemisttasker-figma-build/full-pass/` and are workflow tooling for driving the Figma API. They are not repository code, config, or tests, and none of them writes to the repository.

## 3. Explicit checks performed by this reviewer

- **No repository file modified by the Figma pass.** Every report states its change surface as Figma node ids and/or explicitly states that `state-wave3.json` and `locked-head.json` were NOT edited. No report records any edit, commit, push, merge, deploy, migration, environment change, or database operation. The only repository-adjacent files the pass produced are the reports and scripts in `~/workspace/chemisttasker-figma-build/full-pass/` — outside the repo.
- **No code, config, env, or database touched.** No report mentions `backend/`, `.env`, `settings.py`, `package.json`, `prisma`, migrations, CI workflows, or any database. The repair scripts' only write target is the Figma file; the mock re-execution in the audit and in `repair-mock/` ran Wave-3 build scripts against a mock Figma API in Node — it executed no repository code and wrote nothing to the repo.
- **No backend/API/database concern arises from the Figma work itself.** The mirror is a design artefact: it does not run, serve, store, or call anything. Nothing in the pass creates an endpoint, changes a schema, alters an auth flow, touches a secret, or changes runtime behaviour. The Figma files contain no credentials and no report prints one.
- **Figma-side state files left alone.** `state-wave3.json` / `locked-head.json` were explicitly not edited by any builder; the coordinator owns that state. (Two reports note stale `sourceFile` values in `state-wave3.json` — a record-keeping issue in the build state file, not a code issue; see §5.)

## 4. One distinction that must not be misread — the tip commits are not Figma-pass changes

`delta-567ff208.md` §2 documents real upstream code changes in the range 6c8cec4a → 567ff208 (two commits, `1cac237e` and `567ff208`): 45 backend source files (posting role-lock, chain scope/D17, public-notice alert kind, isolated refund policy behind `BILLING_BUNDLE_CANCELLATION_REFUNDS_ENABLED` default `False`, cancellation support clocks, talent rank / availability integrity), 34 frontend/shared-core source files, and 2 backend migrations (`0017_cancellation_bundle_refund`, `0007_cancellation_support_clocks`, plus `0017_professional_talent_rank`).

Those changes are **the engineering team's own commits on PR #283's branch**, made before and independently of the Figma pass. The Figma pass only **read** them (via GitHub) and mirrored their UI-visible copy/states into Figma. The Figma builders did not author, modify, or deploy any of that code, and this review does **not** constitute a backend review of those upstream commits — their correctness, migrations, and the default-off refund flag are engineering matters for the PR's own review, outside this Figma-only pass.

## 5. Residual items — recorded, none of them a backend concern from this pass

1. **Out of scope, deploy matter (known):** the deployed dashboard runs without a backend — `VITE_API_URL` unset. That is a deployment/configuration matter, not a Figma matter, and nothing in this pass touched it. Flagged here only so it is not lost.
2. **Figma-mirror fidelity note (design record, not code):** `tip-update-preview-copy.md` §1 records that mobile `NativeShiftBoardPreview.tsx` does **not** pass `emptyState` at this head, so the mobile preview would show the `ShiftList` default ("No shifts found" / "No shifts match what you picked.") rather than the new preview copy built onto M83. The mirror therefore shows an intended state the shipped mobile code does not yet wire. This is a mirror-vs-code fidelity question for the Step 2 gate / engineering — it is not a code change made by the Figma pass, and it must not be quoted as the mobile behaviour.
3. **Record-keeping (not code):** `state-wave3.json` `sourceFile` values are stale for several screens (completeness-report §5.3; delta §4 caveat; build-missing-screens M21/M112 overlap), and the M21 record still needs correcting to `/shift-reviews` (rework-m112 report). These are build-state records, not repository files; the coordinator owns the fix.
4. **No backend review of the upstream tip commits was performed here.** If the parent wants the 45 backend files / 3 migrations in the 6c8cec4a → 567ff208 range reviewed, that is a separate code-review task against PR #283, not part of this Figma-only pass.

## 6. Verdict

**No code changed, nothing to review.**

The entire full pass — Step 1 completeness check, tip-delta builds (copy panels, P14/M47, post-shift role lock, preview copy, ShiftsBoard states), the M112–M115 builds and M112 rework, and the black-fill audit and repair (997 + 831 + 886 = 2,714 dead bindings rebound across W1–W62 and M1–M111) — landed in Figma only, through `use_figma` calls, Figma variables/bindings, and frames. No repository code, config, environment, or database was modified by any of it, and no backend/API/database concern arises from the Figma work itself.

**Backend review outcome: PASS (nothing to review). No follow-up backend action is required from this pass.**
