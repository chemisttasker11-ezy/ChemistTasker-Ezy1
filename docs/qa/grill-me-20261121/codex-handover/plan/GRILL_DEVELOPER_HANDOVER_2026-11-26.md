# Grill Me: developer handover

**26 November 2026.** This is for the owner and the developer to read together before anything gets built. It goes with the plan in [GRILL_FINAL_PLAN_2026-11-26.md](GRILL_FINAL_PLAN_2026-11-26.md).

**Nothing in the plan is built yet.** Building starts only after three things:
1. You both confirm or change the decisions in section 3 of the plan.
2. You agree the milestone order in section 4.
3. You confirm the change list of the first milestone.

---

## 1. Where the code stands

| Item | State |
|---|---|
| Canonical repository | `https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1.git`. This is the only release source. |
| `main`, local and remote | `1f00f6b4`. This is the last PR before the grill (#268, the pr257 web and Expo work). |
| Grill builds so far | Branch `integration/grill-20261124` at `7dd48c6b`, in worktree `C:\dev\worktrees\ct-pool-6`. It holds 60 commits on top of `main`: 15 earlier build branches joined together, plus the post-review fixes. **Pushed on 27 Nov as [PR #270](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/270). Not merged.** |
| Gate evidence (corrected 27 Nov) | **Integration `a0b8d01e`:** PostgreSQL 16 ran 2,796 tests, with the same 27 failures as `main`. Shared-core 570 of 570. Web, Next and Expo typecheck, lint, tests and builds pass. No migration drift. API replay: 112 added, 25 changed, none removed. **`bda8306a`:** PostgreSQL ran 2,800 tests, with the 27 baseline failures plus one stale race-test fixture. **`7dd48c6b` (final head):** that fixture is fixed, and its module passed 6 of 6 on PostgreSQL. No frontend files changed after `a0b8d01e`. The three audits pass. There's no full-suite run on the exact final head yet. |
| Not yet run on it | A full gate on the exact final head, signed-in browser end-to-end tests, live Stripe and the checker failover (the extension and Claude bridge are documented; no live Scrapling fallback has been verified), staging, real devices, CodeQL, the backend dependency audit and the kiosk Rust tests. |
| Known open items on it | [GRILL_POST_HANDOVER_REVIEW_2026-11-26.md](GRILL_POST_HANDOVER_REVIEW_2026-11-26.md) has five findings. The owner accepted finding 1 (the browser fallback) and deferred finding 5 (the legacy zero rate). Findings 2 to 4 are fixed (see [GRILL_REVIEW_FIX_SESSIONS_2026-11-24.md](GRILL_REVIEW_FIX_SESSIONS_2026-11-24.md)). Two-factor setup must stay switched off until M2 ships the challenge screens. |

**The milestones build on top of `integration/grill-20261124`, not on `main`.** That branch already contains the first grill answers. The plan's "built already" lines describe that branch, and each line says when something exists only there and not in `main`.

## 2. The documents

| File | What it is |
|---|---|
| [GRILL_FINAL_PLAN_2026-11-26.md](GRILL_FINAL_PLAN_2026-11-26.md) | **Start here.** One organised plan: the concept rules, the effect of all answers by area, the full list of decisions, the milestones and the questions to settle. |
| [GRILL_PART1_EFFECT_AND_PLAN_2026-11-26.md](GRILL_PART1_EFFECT_AND_PLAN_2026-11-26.md) | The working notes, written part by part as the answers arrived. Kept for its file:line detail. The final plan replaces it wherever they differ. |
| `grill-part1-analysis/answers-part4.txt` | All 379 owner answers, in one file. |
| `grill-part1-analysis/report-*.md` | Codex research per area, with file:line references (a, b: part 1; a2, b2: part 2; c3: part 3; d4, e4: part 4). |
| `grill-part1-analysis/my-crosscheck*.md` | My own clash checks for each part. |
| `grill-part1-analysis/docs/areas/GM-XX-*.md` | The question text and how things work today, web and Expo side by side, for each area. |
| [GRILL_OPEN_CALLS_2026-11-24.md](GRILL_OPEN_CALLS_2026-11-24.md) | The 19 open calls from the earlier builds. Plan decisions 19 and 20 settle the two that matter. |

All of these are in `playground/`, which is local only. Never commit them, and never `git add -f` them.

## 3. How each milestone runs

1. **Before it starts:** the orchestrator posts the milestone's exact change list (screens, endpoints, migrations, notices) and the owner confirms it.
2. **Worktree:** one pool worktree per milestone (`C:\dev\worktrees\ct-pool-1..4`). Switch to a branch `grill/mNN-<name>` cut from `integration/grill-20261124`; the tree must be clean first. Never add a new worktree per task.
3. **Who does what:**
   - Codex writes all the code. Use accounts A (`~\.codex`) and B (`~\.codex-b`) in turn, with at most one run per milestone session at a time.
     - The default model is `gpt-6.1-terra`, at medium effort.
     - Use `gpt-6.2-sol` only for cross-module security, privacy or payment logic (M1, M2, M6, M8).
   - The orchestrator (Claude) reviews every diff itself.
   - agy only does visual checks (`--lane visual`): desktop and phone screenshots of every changed screen.
4. **Frontend:** every screen changes on **web, Next (where Next has that screen) and Expo together**, using impeccable, ui-ux-pro-max and ponytail; design-taste-frontend for public or marketing pages. Shared logic goes in `shared-core`. Clients never make their own API calls.
5. **Backend:** business rules live in the domain service modules. Views only parse input, call a service and shape the response. Nothing imports another module's private `_name` helpers.
6. **Gates**, on the exact commit, compared against the previous baseline:
   - Backend: `bash playground/btest.sh <worktree> <labels>` (SQLite) during the work. Run the full PostgreSQL run before merging, compared with the 27 known failures.
   - `shared-core`, web, Next and Expo: typecheck, lint, tests and builds.
   - `node scripts/audit-architecture-boundaries.mjs`, `audit-shared-core-boundary.mjs` and `audit-api-v1-cutover.mjs`, run from the worktree. Also review the layering by hand, because the audits don't catch logic placed in a view.
   - API replay, plus URL, OpenAPI, migration and Celery identity. Every difference gets an explanation.
   - Browser gate: `C:\dev\my-stack\bin\e2e-gate.ps1` with the passes from the repo README.
7. **After it lands:** the owner and the orchestrator confirm the result together, then it merges into the integration branch. Merging into `main` or pushing needs the owner's word, every time.
8. **Context:** one milestone per Claude session, kept under 40% context. Write a handover in `playground/` before going over.

**Owner direction, 29 Nov 2026.** The owner asked Codex to start building the milestones from its own side. When all of that work is finished, the orchestrator reviews it independently: both Claude accounts (`~\.claude` and `~\.claude-b`), one Codex account and the available agy agents (visual checks). This replaces, for this programme, the rule that only the orchestrator reviews diffs. Nothing merges or is pushed without the owner's word.

## 4. Guard rails

- **Docker:** only the owner starts or quits Docker Desktop. Run `docker info` first; if it fails, stop and report "Docker Desktop is not running". Never run `down -v`, prune, or remove volumes. Stop the containers you started.
- **Database:** take a backup before any migration. Data-changing migrations are a last resort, and you say what changed.
- **Production data** (for example decision 33, ending Explorer admin rows) changes only with a backup and the owner's word at deploy time.
- **No direct push to `origin/main`.** The path is PR, then staging, then production. Check the origin and the full SHA of every checkout against the canonical repository before deploying.
- **Keep the kinds apart at every step.** Roster shifts versus posted shifts, own staff versus favourites versus group staff versus public locums, invoices versus timesheets, and direct invite versus generated link. Each change names which kinds it covers (plan section 1).

## 5. First actions after sign-off

1. Record the confirmed or changed decisions in the plan (section 3), with the date.
2. Start wave 1 (plan section 4), 2 or 3 milestones at a time, starting with **M1 Open until paid**, the largest.
3. Post each milestone's change list for the owner to confirm before its first Codex run.
4. Release slices to staging follow the milestone order, each as its own PR with its own staging soak.
