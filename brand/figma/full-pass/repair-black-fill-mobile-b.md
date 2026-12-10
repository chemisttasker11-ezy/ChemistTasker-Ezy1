# Repair pass (mobile batch B) — black-fill rebind, M58–M111

**Date:** 2026-12-02 (AEST) · **File:** Dashboard + Mobile `v27mvg0NQIkUEWwxCAz7jG`,
page "03 — Mobile screens" (`26:2138`) · **Batch:** M58–M111 (repair) + M112–M115 (verify only)
**Source of truth:** `black-fill-audit.md` (same folder). Scripted rebind via `use_figma`
(CLI route, same pattern as `w3-run-dash.py`); no node-by-node manual edits were needed.
**Result: all 54 screens repaired, 886 dead bindings rebound, 0 remaining.**
No screen in this batch could not be repaired.

## Method (what the script did — and did not do)

- Resolved the 6 target variables **by name** in the Dashboard file's own collections
  (live, this session — matches the audit exactly):
  `color/bg/page` → `VariableID:2:119`, `color/bg/surface` → `2:120`,
  `color/text/primary` → `2:127`, `color/text/secondary` → `2:128`,
  `color/text/muted` → `2:129`, `color/border/default` → `2:132`.
  (`color/text/muted` was resolved but never needed — see below.)
- Walked each target screen subtree and rebound **only** paints that are solid black
  `{r:0,g:0,b:0}` with **empty** `boundVariables` — the exact signature of the dead `3:x`
  bindings (`getVariableByIdAsync("VariableID:3:x")` returns null in this file, so
  `setBoundVariableForPaint` left the black base paint behind). Role per node:
  - screen root frame → `bg/page`; `content` frame → `bg/page`;
    `MobileHeader` frame → `bg/surface`; card frames → `bg/surface` fill +
    `border/default` stroke; any black stroke → `border/default`
    (mobile scripts bind only `3:15` as a stroke); `avatar` ellipse → `text/primary`
    (coordinator's ruling — consistency with the Public file);
    `header-divider` rectangle → `border/default` (did not occur in this batch).
  - TEXT fills by font (the only two text colours the mobile Wave-3 scripts emit):
    Outfit SemiBold / Inter Semi Bold / Medium / Bold → `text/primary`;
    Inter Regular → `text/secondary`. No `3:12` (muted) text exists in any mobile
    Wave-3 script (verified by grep over `w3-m*.js`), so no text was bound to muted.
  - Any node that did not match a rule was logged as unclassified/ambiguous and left
    untouched — **zero occurred** across all 54 screens (0 unclassified, 0 ambiguous, 0 errors).
- **Skipped, untouched:** every `INSTANCE` subtree (library components render correctly);
  every paint that already had a binding (tip frames, #283 dialog frames, the 2 cards on
  M83 the role-lock fix had already rebound, SPEC NOTE frames); the white unbound
  `spacer` frame inside `MobileHeader` (default white fill, not a dead binding);
  logo IMAGE fills; all copy, layout, geometry and screen sizes.
- **Not touched, per scope:** Public file (no call ever used its file key), web screens,
  M1–M57, M112–M115 (verify only — see below). `state-wave3.json` and `locked-head.json`
  were not edited.

## Pilot (M58, before the batch)

M58 live dump before repair matched the audit exactly: 7 black fills, 3 black strokes,
10 black texts. Pilot rebind: **7 / 3 / 10 = 20**, 0 unclassified/ambiguous/errors.
Read-back after repair — every rebound paint resolves to the intended value:
`bg/page #f7f9fc` (root + content), `bg/surface #ffffff` (header + cards),
`border/default #e5ecf7` (card strokes), `text/primary #06123a` (titles + avatar),
`text/secondary #5e6b8d` (body + bell). Zero black-unbound paints remain.
Screenshot viewed: white page, white cards, navy titles, grey-blue body — readable.

## Per-screen results (dead bindings rebound)

Counts are fills / strokes / texts / total. "Audit" = `black-fill-audit.md` §6 as-built
count for the screen; "Δ" explains any difference (see notes below the table).

| Screen | Fills | Strokes | Texts | Total | Audit | Δ |
|---|---:|---:|---:|---:|---:|---|
| M58 — Finance invoice history + payment | 7 | 3 | 10 | **20** | 20 | — |
| M59 — Finance items | 6 | 2 | 7 | **15** | 15 | — |
| M60 — Finance receipt | 5 | 1 | 5 | **11** | 11 | — |
| M61 — Finance received | 6 | 2 | 7 | **15** | 15 | — |
| M62 — Rewards pills | 8 | 4 | 15 | **27** | 27 | — |
| M63 — Settings (mobile) | 8 | 4 | 14 | **26** | 26 | — |
| M64 — Share saved | 5 | 1 | 5 | **11** | 11 | — |
| M65 — Share scan | 5 | 1 | 6 | **12** | 12 | — |
| M66 — Share worker | 5 | 1 | 6 | **12** | 12 | — |
| M67 — Membership apply | 5 | 1 | 5 | **11** | 11 | — |
| M68 — Referee questionnaire | 5 | 1 | 5 | **11** | 11 | — |
| M69 — Referee reject | 5 | 1 | 5 | **11** | 11 | — |
| M70 — Profile network QR | 5 | 1 | 7 | **13** | 13 | — |
| M71 — Profile ratings | 7 | 3 | 11 | **21** | 21 | — |
| M72 — Owner setup onboarding | 5 | 1 | 5 | **11** | 11 | — |
| M73 — Owner setup pharmacies | 5 | 1 | 5 | **11** | 11 | — |
| M74 — Not found redirect | 5 | 1 | 5 | **11** | 11 | — |
| M75 — Owner dashboard | 7 | 3 | 8 | **18** | 18 | — |
| M76 — Owner profile | 5 | 1 | 5 | **11** | 11 | — |
| M77 — Owner pharmacies | 5 | 1 | 5 | **11** | 11 | — |
| M78 — Owner chain | 5 | 1 | 5 | **11** | 11 | — |
| M79 — Owner staff | 5 | 1 | 5 | **11** | 11 | — |
| M80 — Owner locums | 5 | 1 | 5 | **11** | 11 | — |
| M81 — Owner subscription seats | 6 | 2 | 7 | **15** | 15 | — |
| M82 — Owner onboarding | 5 | 1 | 5 | **11** | 11 | — |
| M83 — Owner post-shift | 9 | 5 | 15 | **29** | 31 | −2, note 1 |
| M84 — Owner More | 10 | 6 | 15 | **31** | 31 | — |
| M85 — Organisation dashboard | 5 | 1 | 5 | **11** | 11 | — |
| M86 — Organisation profile | 5 | 1 | 5 | **11** | 11 | — |
| M87 — Organisation invite | 5 | 1 | 6 | **12** | 12 | — |
| M88 — Organisation pharmacies | 5 | 1 | 5 | **11** | 11 | — |
| M89 — Organisation billing | 5 | 1 | 6 | **12** | 12 | — |
| M90 — Organisation More | 5 | 1 | 5 | **11** | 11 | — |
| M91 — Admin home | 11 | 7 | 17 | **35** | 35 | — |
| M92 — Admin pharmacies | 5 | 1 | 5 | **11** | 11 | — |
| M93 — Admin More | 5 | 1 | 5 | **11** | 11 | — |
| M94 — Worker home | 10 | 6 | 16 | **32** | 32 | — |
| M95 — Worker profile pharmacist | 11 | 7 | 10 | **28** | 28 | — |
| M96 — Worker profile other staff | 12 | 8 | 11 | **31** | 31 | — |
| M97 — Worker availability | 7 | 3 | 7 | **17** | 17 | — |
| M98 — Worker publish availability | 5 | 1 | 5 | **11** | 11 | — |
| M99 — Worker roster | 5 | 1 | 5 | **11** | 11 | — |
| M100 — Worker interests | 5 | 1 | 5 | **11** | 11 | — |
| M101 — Worker learning | 5 | 1 | 5 | **11** | 11 | — |
| M102 — Worker More | 5 | 1 | 5 | **11** | 11 | — |
| M103 — Explorer dashboard | 9 | 5 | 14 | **28** | 28 | — |
| M104 — Explorer profile | 9 | 5 | 8 | **22** | 22 | — |
| M105 — Explorer More | 5 | 1 | 5 | **11** | 11 | — |
| M106 — Shifts board (all roles) | 12 | 8 | 47 | **67** | 37 | +30, note 2 |
| M107 — Calendar (all roles) | 5 | 1 | 5 | **11** | 11 | — |
| M108 — Chat (all roles) | 5 | 1 | 5 | **11** | 11 | — |
| M109 — Pharmacy hub (all roles) | 5 | 1 | 6 | **12** | 11 | +1, note 3 |
| M110 — Invoices (all roles) | 7 | 3 | 7 | **17** | 17 | — |
| M111 — Pills in-workspace | 5 | 1 | 5 | **11** | 11 | — |
| **BATCH TOTAL** | **337** | **121** | **428** | **886** | **857** | **+29** |

**Notes on the three deltas** (reconciled exactly: −2 +30 +1 = +29; fills net 0, strokes net 0, texts +29):

1. **M83 (−2 vs as-built 31; audit predicted live 27, found 29).** The audit expected
   the role-lock fix's 2 rebound cards (4 bindings) to still be present, giving live 27.
   Only 1 card's worth (1 fill + 1 stroke) was still bound when this repair ran; the
   other card's fill + stroke were dead again — most likely rebuilt by the later M83
   preview/tip work. Either way the outcome is verified clean: after this repair M83
   has **zero** black-unbound paints (idempotency re-run + after-screenshot, both below).
2. **M106 (+30: +1 fill, +1 stroke, +28 texts).** Post-Wave-3 additions built with the
   same broken pattern, so the audit's Wave-3-only mock did not count them: the
   tip-built `board-states — paged empty states + Filters` card (7 empty-state
   sub-frames, 27 texts) and the in-screen `terms-dialog — overlap state` frame plus
   the `Accept this offer at {pharmacy}?...` text (#283 M106 copy). All 30 were
   classified by the same rules (Outfit SemiBold / Inter Semi Bold → primary,
   Inter Regular → secondary; card frames → surface/border) and read back resolving
   to `2:120 #ffffff` / `2:132 #e5ecf7` / `2:127 #06123a` / `2:128 #5e6b8d`.
   Pre-bound nodes inside M106 were untouched (e.g. `overlap-warning` frame, already
   bound to `2:145 #fdf0d9`; the #283 dialog buttons are instances).
3. **M109 (+1 text).** Tip-built `hub load error (tip 567ff208)` frame: its frame was
   already bound `2:x`, but its title text `Hub — failed load` (Outfit SemiBold) was
   dead and is now bound to `text/primary 2:127`. The SPEC NOTE frame inside M109
   (`#fff8e1` fill, `#d9a321` stroke) and the `hub error` text bound to `2:148 #b42318`
   were already correct and untouched.

## Verification

- **Binding read-back (whole batch):** the repair script was re-run over all 54 screens
  (M58 pilot + 3 batch chunks) after the repair. Result: **0 dead bindings rebound,
  0 unclassified, 0 ambiguous, 0 errors** — i.e. no solid-black unbound paint remains
  in any M58–M111 subtree. The script is idempotent, so this is a complete re-scan,
  not a sample.
- **M58 pilot read-back:** resolved values listed under "Pilot" above (all six targets
  correct); screenshot viewed — white/readable.
- **Screenshot sampling (before → after, viewed):** M62, M71, M84, M94, M106
  (before: black screen/content, invisible free text, only library instances visible;
  after: white `bg/page`, white cards, navy `text/primary` titles, grey-blue
  `text/secondary` body — all text readable). Plus M58 after and M83 after (white/readable;
  M83's 5 step cards + Review + Private posting drafts all legible).
  PNGs: `repair-shots-mobile-b/` in this folder
  (`shot-M62-before/after.png`, `shot-M71-before/after.png`, `shot-M84-before/after.png`,
  `shot-M94-before/after.png`, `shot-M106-before/after.png`, `shot-m58-after.png`,
  `shot-M83-after.png`, `shot-M112/113/114/115-verify.png`).
- **M112–M115 (verify only, NOT rebound):** binding scan of all four screens —
  every paint bound to a `2:x` variable (M112: 37 bound paints / 9 var IDs;
  M113: 92 / 12; M114: 55 / 8; M115: 73 / 13; zero non-`2:x` IDs), and all four
  screenshots viewed — white/readable, correct. **One nuance, not a defect:** each of
  the four screens has exactly 2 literal-black unbound paints — the `🔔` bell text and
  the `avatar` ellipse in `MobileHeader`. Both are the pre-existing header pattern the
  audit already records: the bell is an emoji (renders gold regardless of fill — visible
  as gold in all four screenshots) and the avatar is the file's intentional black
  placeholder (audit §4: leaving it literal black is acceptable; the batch-B screens
  were rebound to `2:127 #06123a` per the coordinator's ruling, which is visually
  equivalent). Per instructions these four screens were **not** rebound.

## Screens that could not be repaired

None. All 54 screens repaired; no screen left black, no unclassified/ambiguous node,
no script error.

## Observations for the Step 2 gate (pre-existing, not caused by this repair)

- The `ShellTabBar` instance renders its centre "Post shift" label half-clipped under
  the hero ellipse on M84, M94, M112, M114 (and M106 before/after). Instances were
  out of scope and untouched — flagging for the gate reviewers, not a repair issue.
- M106's accept-dialog copy (`Accept this offer at {pharmacy}? If manager confirmation
  is required…`) is unchanged (copy was out of scope); the marketer's open product-copy
  question on it still stands.
- M83's `Private posting drafts` card still carries the `CONTRADICTION GM-10-OD-10` copy
  verbatim — untouched, as instructed.
