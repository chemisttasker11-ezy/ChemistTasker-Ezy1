# Figma — front-end polish / full pass

Figma-first mirror of the ChemistTasker front end, built from the PR #283
branch code (not staging, not main).

## What this is

- **Source head:** `8f25af2c1da8235ac077b53dbc6b11c5419272f6`
  (branch `phase3/acceptance-20261202`, PR #283; see `locked-head.json` —
  the head moved during the pass: 6c8cec4a → 567ff208 → f74eaa08 →
  ae7c5175 → 8f25af2c, deltas in `full-pass/delta-*.md`).
- **Scope:** 226 screens, re-verified live in Figma on 2026-12-02:
  49 Public + 62 Web + 115 Mobile.
- **Files:** two Figma files, Public and Dashboard + Mobile. The actual
  Figma files live in Figma — they are NOT in git. This folder is the
  manifests, state, deltas, reviews and fix reports only.

## Verdicts (senior frontend review, PR #283 full pass)

| Area | Verdict |
|---|---|
| Public | CLOSED |
| Mobile A | CLOSED |
| Web | CONDITIONAL PASS — W61 screenshot + W43 check outstanding (evidence-only) |
| Mobile B | CONDITIONAL PASS — Sliders icon accepted omission |

Senior backend: PASS (no code changed). Security: PASS (no secrets involved).

## Open items (from `full-pass/pr283-full-pass-report.md`)

- Re-verify Groups 5–6 screenshots owed (22 public + 42 mobile-B).
- M106 accept-dialog copy is a product decision owed by Eslam.
- M19 subtitle, P03 search/filter, Supabase widget question — see the report.

## Contents

- `manifest-public.md`, `manifest-dashboard-mobile.md` — per-screen manifests.
- `locked-head.json`, `state-foundation.json`, `state-library.json`,
  `state-tokens-decided.json`, `state-wave3.json`, `violet-scale.md` —
  build state and decided tokens.
- `pr281-delta.md`, `pr283-delta.md`, `pr283-completion-report.md`,
  `NOTES-for-review.md` — deltas and completion reports.
- `full-pass/` — the full-pass report, per-page reviews (design / UI-UX /
  copy / UX / marketer for Public, Web, Mobile A, Mobile B), senior
  frontend reviews, fix reports, black-fill audit + repairs, re-verify
  sweep, and head deltas. Working scripts, tip dumps and the hundreds of
  MB of verification screenshots are NOT in git.
- `evidence/` — 6 representative screenshots only (M106 dialog,
  M110 states), <1 MB total.

## Excluded (deliberately)

- `chemisttasker-figma-build/repo/` (~290 MB) — a full copy of the repo
  at the pass head; the code already lives in this repo's history.
- `chemisttasker-figma-build/_build/` and `full-pass/` script/dump/
  screenshot folders (~44 MB) — intermediates and working files.
- `run_figma.sh` and other build scripts — working tools, not deliverables.
