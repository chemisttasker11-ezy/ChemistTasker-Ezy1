# Black-fill audit — broken variable bindings in the ChemistTasker Figma files

**Date:** 2026-12-02 (AEST) · **Scope:** read-only audit, no Figma edits made
**Files:** Public `vEWO5rnUbT3nrjBQsH99TY` · Dashboard + Mobile `v27mvg0NQIkUEWwxCAz7jG`
**Auditor method:** (1) live Figma reads (`get_metadata`, `get_variable_defs`, `get_design_context`, `get_screenshot`);
(2) static execution of the Wave 3 build scripts (`_build/w3-*.js`) against a mock Figma API that records every
`bindFill` / `bindStroke` call with its `VariableID` and screen — this replays the exact binding calls, including
loops and shared helpers, without touching Figma; (3) cross-check against prior live plugin dumps
(`full-pass/tip-dumps/inspect-vars` + `inspect-text`) and the two builders' screenshot-verified reports.

## Verdict (one line)

**Root cause CONFIRMED. The defect is file-wide in the Dashboard + Mobile file only: all 173 Wave-3 screens
(62 web W1–W62 + 111 mobile M1–M111) carry dead `VariableID:3:x` bindings — 2,646 in total — and render
black. The Public file is NOT affected: its variables genuinely live under `3:x`, so the same IDs resolve there
and all 49 public screens render correctly.**

## 1. Root cause — confirmed

Wave 3 built both files' screens from one shared helper file, `_build/w3-helpers.js` (+ `w3-dash.js` for the
Dashboard file). Every fill / stroke / text colour in those helpers is bound by hardcoded ID, e.g.
`bindFill(screen, "VariableID:3:2")`, `tx(..., {color: "VariableID:3:10"})`. The helpers' own header comment
says they are **"Public file variable IDs"** — and in the Public file that is true. But the Dashboard + Mobile
file's variables live under **`2:x`**, not `3:x`.

The helpers comment also promises a fix that never existed: *"Dashboard file differs only for Color-collection
aliases — see DASHBOARD_IDS override at build time."* A repo-wide grep finds **no `DASHBOARD_IDS` anywhere** —
only that comment. `w3-run-dash.py` concatenates the **identical** `w3-helpers.js` (with `3:x` IDs) for dashboard
builds. So every dashboard/mobile screen was built with the Public file's IDs.

The failure mechanism, exactly as built:

```js
function boundPaint(v){ return figma.variables.setBoundVariableForPaint(
    {type:"SOLID", color:{r:0, g:0, b:0}}, "color", v); }
async function bindFill(node, varId){ node.fills = [boundPaint(await V(varId))]; }  // V = getVariableByIdAsync
```

In the Dashboard file `getVariableByIdAsync("VariableID:3:10")` returns **null** (verified live by the Post Shift
role-lock builder). `setBoundVariableForPaint(paint, "color", null)` leaves the base paint untouched and binds
nothing — so every such call produces a **literal solid-black fill `{r:0,g:0,b:0}` with empty `boundVariables`**.
That is exactly what the live file shows (see evidence below). It is not a missing-binding problem: the scripts
bound everything they created (0 `tx()` calls without a colour in any Wave-3 script); the bindings just point at
IDs that do not exist in that file. Plain `fr()` frames created with no `bindFill` call are transparent, not
black, and are not defects.

**Evidence chain (all live, read-only):**

| # | Evidence | Result |
|---|----------|--------|
| 1 | `getVariableByIdAsync("VariableID:3:10")` in Dashboard file (role-lock builder, plugin) | `null`; `VariableID:2:127` resolves to `color/text/primary` |
| 2 | `get_variable_defs` on M2 text `26:2163` "Welcome back" (Dashboard) | `{}` — nothing bound (dead `3:10`) |
| 3 | `get_variable_defs` on M2 form card `26:2165` (fill `3:3` + stroke `3:15`) | 10 vars, all from child instances — **no `bg/surface`, no `border/default`** |
| 4 | `get_variable_defs` on M2 content `26:2162` (fill `3:5`) and M2 root `26:2156` | 10 vars, all from instances/tip frame — **no `bg/page`** |
| 5 | `get_variable_defs` on W30 root `25:761` | 13 vars; `bg/surface` + `border/default` present **only because the 2 cards were rebound by the role-lock fix**; `bg/page` still absent |
| 6 | `get_design_context` on M2 `26:2156` | root + header render as `bg-black`, bell text `text-black` |
| 7 | Plugin dumps `tip-dumps/inspect-vars` / `inspect-text` (live nodes) | Panels `24:295`, `25:708`, `26:2869`, `27:2437`: fills `{"type":"SOLID","bound":"{}","color":{"r":0,"g":0,"b":0}}`; texts incl. M2 `26:2163`/`26:2164`: `fillBound:"{}", fillColor:{r:0,g:0,b:0}` |
| 8 | Screenshots taken in this audit (viewed) | M2, M15, M19: black screen/content, invisible free text, only library instances render (TextField, Button, tab bar). M112 (rebound control): white/readable. W30: black except SideNav/TopBar + the **exact 2 cards** the role-lock builder rebound |
| 9 | `get_variable_defs` on P01 headline `16:19` (Public) | `{"var(--ct-text-primary)":"#06123a"}` — `3:10` **resolves** in Public |
| 10 | `get_variable_defs` on P01 hero-visual `16:39` (Public) | `tone-violet-bg #e3def4` (+ text vars) — `3:32` **resolves** in Public |
| 11 | P01 screenshot pixel analysis (this audit) | **0.0% black pixels**; dominant colours `#ffffff`, `#f7f8fc` (subtle-bg), `#021f4c` (navy), `#e3def4` (tone-violet-bg) — the resolved variable values |
| 12 | Mock re-execution of all 65 Wave-3 screen scripts | 222 screens, 4,985 `3:x` binding calls as built (2,646 Dashboard + 2,339 Public); every screen ≥ 5 |

## 2. Variable collections actually found

### Dashboard + Mobile file (`v27mvg0NQIkUEWwxCAz7jG`) — variables are `2:x` (+ later `9:x`)

From `state-foundation.json`, the live plugin dumps, and `get_variable_defs` results:

| Collection | Collection ID | Variables | ID range |
|---|---|---|---|
| Brand | `VariableCollectionId:2:2` | 112 primitives | `VariableID:2:7` – `2:118` |
| Color | `VariableCollectionId:2:3` | 63 semantic aliases | `VariableID:2:119` – `2:163` |
| Spacing | `VariableCollectionId:2:4` | 8 | (in `2:x` range) |
| Radius | `VariableCollectionId:2:5` | 12 | (in `2:x` range) |
| Typography | `VariableCollectionId:2:6` | 51 | (in `2:x` range) |
| (later additions, same Brand collection) | — | 11 | `VariableID:9:3` – `9:13` |

Colour modes: Light `2:1`, Dark `2:2`. Total **257 variables per file** (246 foundation + 11 added).
Key semantic IDs verified live: `2:120` = `color/bg/surface`, `2:127` = `color/text/primary`,
`2:128` = `color/text/secondary`, `2:129` = `color/text/muted`, `2:131` = `color/text/on-brand`,
`2:132` = `color/border/default`, `2:133` = `color/border/input`, `2:143`–`2:148` = `color/status/*`,
`2:149`–`2:157` = `color/tone/*`. **No `3:x` variable or collection exists in this file.**

### Public file (`vEWO5rnUbT3nrjBQsH99TY`) — variables are `3:x` for semantics (+ `2:x` primitives)

Verified live per-node (not from the build record): `3:10` → `color/text/primary` (`#06123a`),
`3:32` → `color/tone/violet-bg` (`#e3def4`); P01-subtree aggregate resolves `bg/page #f7f9fc`,
`bg/surface #ffffff`, `text/primary #06123a`, `text/secondary #5e6b8d`, `text/muted #525d7a`,
`text/on-brand #ffffff`, `border/default #e5ecf7`, `tone-violet-bg #e3def4`, `subtle-bg #f7f8fc`,
`soft-primary #e2ddf4`, `brand/navy #021f4c`, `brand/violet #421cad`, `brand/magenta #cd06ba`,
`brand/cyan #01c2d9`, `brand/success #117a50`, `radius/button 10`, `radius/control 12`. The `2:x`
primitives (`2:7` navy, `2:8` violet, `2:9` magenta, `2:10` cyan) also resolve in Public (navy sections
and violet eyebrow labels render correctly).

⚠️ **Record discrepancy:** `state-foundation.json` claims the Public file's collections are `2:2`–`2:6`
(the Dashboard numbering). The live per-node tests contradict that for the semantic variables — Public's
semantics resolve via `3:x`. The full Public collection inventory was not enumerated in this audit (the MCP
`get_variable_defs` tool returns names, not collection IDs); the discrepancy does not affect the verdict,
because Public renders correctly either way.

## 3. Scope — counts

Counts are **dead-binding calls as built** (mock re-execution of the Wave-3 scripts), cross-validated against
the live evidence in §1. "Dead fill" = frame/ellipse/rectangle fill, "dead text" = free-standing text fill,
"dead stroke" = stroke. Library instances are **not** counted — their bindings are correct and they render
correctly (that is why buttons, text fields, SideNav, TopBar and tab bars are visible on otherwise black
screens). Tip additions, #283 dialog frames (`32:28xx`) and SPEC NOTE frames are also excluded (all `2:x`,
correct).

### Dashboard + Mobile file — ALL 173 Wave-3 screens affected

| Group | Screens | Dead fills | Dead strokes | Dead texts | **Total dead** | Valid direct `2:x` |
|---|---|---|---|---|---|---|
| Web W1–W62 | 62 | 276 | 152 | 530 | **958** | 0 |
| Mobile M1–M111 | 111 | 663 | 219 | 806 | **1,688** | 0 |
| **Dashboard total** | **173** | **939** | **371** | **1,336** | **2,646** | **0** |

Per-screen range: web min 5 / max 33 (median 14); mobile min 9 / max 37 (median 12). **No Dashboard
screen has 0 dead bindings** — every screen root alone contributes at least `3:2` (screen bg) + `3:5`
(content bg) + header/text bindings. The Dashboard scripts use only seven `3:x` IDs: `3:2`, `3:3`, `3:5`,
`3:10`, `3:11`, `3:12`, `3:15`.

**Live-count adjustment:** W30 and M83 each had 2 cards rebound to `2:x` by the role-lock fix (1 fill +
1 stroke per card = 4 bindings each). Their **current** live dead counts are therefore W30: 33 − 4 = **29**,
M83: 31 − 4 = **27**, not the as-built 33/31 in the table. Everything else on both screens is still black
(confirmed by the W30 screenshot in this audit: only SideNav/TopBar + those 2 white cards render).

### Public file — 49 screens, NOT affected

| Group | Screens | `3:x` refs (all resolve) | Valid direct `2:x` |
|---|---|---|---|
| Public P01–P49 | 49 | 2,339 (397 fills + 157 strokes + 1,785 texts) | 72 |

The Public scripts use the same ten `3:x` IDs (`3:2`, `3:3`, `3:5`, `3:10`, `3:11`, `3:12`, `3:14`,
`3:15`, `3:23`, `3:32`). P01 alone exercises **all ten**, and P01 renders correctly end to end (0.0%
black pixels; zoomed hero shows white page, navy headline, lavender hero-visual). Since variables are
file-scoped, all ten resolve file-wide, so **all 49 public screens are unaffected**. The 72 valid `2:x`
refs are chip dots / eyebrow labels / navy section fills (`2:7` navy ×10, `2:8` violet ×57, `2:9`
magenta ×2, `2:10` cyan ×3). The repair script `w3-p01-repair6.js` added 2 store buttons with `3:3` /
`3:10` bindings — valid in Public (they render white with dark text); not a defect.

### Unaffected screens / areas checked

- **M112–M115** (Ratings history, Timesheet detail, Other staff More, Location attendance) — built by
  cloning reference frames and **rebinding to variables by name**; render white/readable (M112 screenshot
  verified in this audit: `#ffffff` / `#f7f9fc` dominant). These are the only 4 correct mobile screens.
- **P01–P49** — all unaffected (see above).
- **Components pages (9:2) and Foundations pages (2:253 Dashboard / 3:136 Public)** — not screens; the
  library components built on them carry correct bindings (instances render correctly everywhere). No
  black-fill defect was found in any component by any builder; the library-fix scripts contain zero
  `VariableID` references (they fixed layout, not bindings).
- **W30 / M83** — partially repaired (2 cards each); remainder still black.
- **SPEC NOTE frames** (5) — not user-visible screens; not counted.

## 4. Is the `3:x` → `2:x` mapping deterministic?

**No — not by numeric suffix. Yes — by semantic role, for the seven IDs the Dashboard file uses.**

Counter-examples (suffix mapping is false): `3:10` → `2:127` (not `2:10`, which is `brand/cyan`);
`3:3` → `2:120` (not `2:3`, which is the Color *collection* ID); `3:15` → `2:132`. A repair that
subtracts or re-bases the numeric suffix would bind the wrong variables.

What **is** deterministic is the role: each `3:x` ID was used consistently for exactly one purpose across
all 222 screens, and the Public file itself is the Rosetta Stone — the same IDs resolve there to named
variables (`get_variable_defs` returns the name). The mapping below is therefore established three ways:
(a) Public-file resolution, (b) the two prior repair precedents (role-lock fix used `2:120`/`2:132`;
missing-screens rebind used `color/bg/page`, `color/bg/surface`, `color/border/default`,
`color/text/primary|secondary|muted`, `color/status/warning-fg`), (c) the tip-build scripts' `2:x` usage.

| Dead ID (`3:x`) | Used for (role, from script context) | Repair target (resolve **by name**) | Target ID (Dashboard) | Confidence |
|---|---|---|---|---|
| `3:2` | Screen / page background (every screen root, 1× per screen) | `color/bg/page` | `2:119` (inferred — primitives end `2:118`, surface is `2:120`) | High |
| `3:3` | Surface — header, cards, chips, footers (white) | `color/bg/surface` | `2:120` | **Verified** (role-lock fix + live) |
| `3:5` | Content-column / section background | `color/bg/page` (precedent) — alt: `color/bg/subtle` | `2:119` (or subtle's ID, by name) | High, with a design note* |
| `3:10` | Primary text (titles, headings, labels) | `color/text/primary` | `2:127` | **Verified** (Public resolution + tip builds) |
| `3:11` | Secondary text (body, subtitles) | `color/text/secondary` | `2:128` | **Verified** (Public aggregate + tip builds) |
| `3:12` | Muted text (captions, footer small print) | `color/text/muted` | `2:129` | **Verified** (Public aggregate + inspect-text dump) |
| `3:15` | Borders (card strokes, dividers, checkbox strokes) | `color/border/default` | `2:132` | **Verified** (role-lock fix + tip panels) |
| `3:14` | Text on dark/brand backgrounds (navy panels, violet badge) | `color/text/on-brand` | `2:131` | High — **Public-only**, not used in Dashboard |
| `3:23` | "Done" status text (1 occurrence, P01 calendar demo) | `color/status/success-fg` (probable) | `2:144` | Low — **Public-only**, unconfirmed (no success variable in P01's aggregate) |
| `3:32` | Tinted visual panels (hero-visual, calculator card, covers) | `color/tone/violet-bg` | `2:149` | **Verified** (Public per-node resolution) — **Public-only**, not used in Dashboard |

\* `3:5` design note: in the old file `3:2` and `3:5` were *different* variables, so they were presumably
different grounds; the missing-screens rebind precedent maps **both** to `color/bg/page`, and the two
candidates (`bg/page #f7f9fc` vs `bg/subtle #f7f8fc`) differ by one blue step — visually indistinguishable.
Follow the precedent (`bg/page`) unless design wants the content ground distinct, in which case use
`color/bg/subtle` by name.

**Dashboard repair needs only the first seven rows** — `3:14`, `3:23`, `3:32` never occur in the Dashboard
file. The repair must resolve variables **by name** (e.g. `getLocalVariableCollectionsAsync` → find by
`variable.name`), never by arithmetic on the ID, and must verify each rebound node afterwards
(`boundVariables` non-empty, fill not `{r:0,g:0,b:0}`).

**Special case — mobile avatar ellipse:** `mobShell` binds the avatar ellipse to `3:10` (text/primary).
It is the file's intentional black placeholder (missing-screens builder kept it black deliberately).
Rebinding it to `2:127` (`#06123a`, near-black navy) is visually equivalent; leaving it literal black is
also acceptable — decide once, apply uniformly to all 111 mobile screens, do not treat it as a defect
either way.

## 5. Recommended repair approach

1. **Scope:** Dashboard + Mobile file only — 173 screens (W1–W62, M1–M111). Public file needs nothing.
   Do not touch Foundations/Components; do not touch M112–M115 (already correct).
2. **Mechanism:** a plugin script (same `use_figma` route the builders used) that walks each screen
   subtree and, for every paint whose `boundVariables` is empty **and** whose colour is `{r:0,g:0,b:0}`
   on a node the Wave-3 scripts created, rebinds it by the table in §4 — resolving the target variable
   **by name** in the file's own collections. Do not rebind by ID suffix. Do not rebind the avatar
   ellipse without the §4 decision, and do not touch literal-black elements that are intentional
   (logo image fills, the black placeholder avatar if that decision is "leave it").
3. **Order / verification:** repair per screen, then verify per screen — screenshot-sample every screen
   (or at minimum one per shell pattern: mobile with/without tab bar, web with SideNav, dialog-heavy
   screens) and assert `boundVariables` non-empty on the rebound nodes. The W30/M83 two-card fix is the
   proven pattern; the M112–M115 rebind is the proven whole-screen pattern.
4. **Do not** "fix" the Public file: its `3:x` bindings are correct there. Any global find-and-replace of
   `3:x` → `2:x` across both files would **break** the Public file.
5. **Process fix (root-cause prevention):** the helpers hardcode one file's IDs. The `DASHBOARD_IDS`
   override must actually be implemented (or the helpers must resolve by variable **name** per file)
   before any future Wave runs, and the helpers' "Public file variable IDs" comment must be corrected.
   Also correct `state-foundation.json`'s Public collection IDs (`2:2`–`2:6`) to match the live `3:x`
   semantics, or the next builder will repeat this mistake.

## 6. Full affected-screen list — Dashboard + Mobile file

As-built dead counts from the mock re-execution (fills / strokes / texts / total; "valid" = direct `2:x`
bindings in the Wave-3 scripts, always 0 here). W30/M83 live counts are 4 lower each (see §3).

| Screen | Dead fills | Dead strokes | Dead texts | Total dead | Valid |
|---|---:|---:|---:|---:|---:|
| M1 — Welcome (/welcome) | 5 | 1 | 6 | **12** | 0 |
| M10 — Access denied (/access-denied) | 5 | 1 | 5 | **11** | 0 |
| M100 — Worker interests (/pharmacist/interests) | 5 | 1 | 5 | **11** | 0 |
| M101 — Worker learning (/pharmacist/learning) | 5 | 1 | 5 | **11** | 0 |
| M102 — Worker More (/pharmacist/more) | 5 | 1 | 5 | **11** | 0 |
| M103 — Explorer dashboard (/explorer/dashboard) | 9 | 5 | 14 | **28** | 0 |
| M104 — Explorer profile (/explorer/profile) | 9 | 5 | 8 | **22** | 0 |
| M105 — Explorer More (/explorer/more) | 5 | 1 | 5 | **11** | 0 |
| M106 — Shifts board (all roles) | 11 | 7 | 19 | **37** | 0 |
| M107 — Calendar (all roles) | 5 | 1 | 5 | **11** | 0 |
| M108 — Chat (all roles) | 5 | 1 | 5 | **11** | 0 |
| M109 — Pharmacy hub (all roles) | 5 | 1 | 5 | **11** | 0 |
| M11 — Offline changes (/offline-changes) | 5 | 1 | 5 | **11** | 0 |
| M110 — Invoices (all roles) | 7 | 3 | 7 | **17** | 0 |
| M111 — Pills in-workspace (owner/org/admin) | 5 | 1 | 5 | **11** | 0 |
| M12 — Personal calendar (/personal-calendar) | 5 | 1 | 5 | **11** | 0 |
| M13 — Next shifts (/next-shifts) | 5 | 1 | 5 | **11** | 0 |
| M14 — My roster (/my-roster) | 5 | 1 | 5 | **11** | 0 |
| M15 — My hours (/my-hours) | 5 | 1 | 6 | **12** | 0 |
| M16 — My leave (/my-leave) | 6 | 2 | 7 | **15** | 0 |
| M17 — Attendance PIN (/attendance-pin) | 5 | 1 | 7 | **13** | 0 |
| M18 — Kiosk link (/kiosk-link) | 5 | 1 | 7 | **13** | 0 |
| M19 — Attendance hub (/attendance) | 7 | 3 | 9 | **19** | 0 |
| M2 — Login (/login) | 6 | 2 | 7 | **15** | 0 |
| M20 — Ratings (/ratings) | 5 | 1 | 6 | **12** | 0 |
| M21 — Shift reviews (/shift-reviews) | 5 | 1 | 5 | **11** | 0 |
| M22 — Team cover (/team-cover) | 5 | 1 | 7 | **13** | 0 |
| M23 — Offer requirements (/offer-requirements/[id]) | 5 | 1 | 6 | **12** | 0 |
| M24 — Booking cancellations (/booking-cancellations) | 6 | 2 | 8 | **16** | 0 |
| M25 — Admin invitations (/admin-invitations) | 6 | 2 | 9 | **17** | 0 |
| M26 — App preferences (/app-preferences) | 5 | 1 | 5 | **11** | 0 |
| M27 — Workforce settings (/workforce-settings) | 7 | 3 | 11 | **21** | 0 |
| M28 — Workforce timesheets (/workforce-timesheets) | 6 | 2 | 9 | **17** | 0 |
| M29 — Workforce leave balances (/workforce/leave-balances) | 5 | 1 | 7 | **13** | 0 |
| M3 — Register (/register) | 7 | 3 | 9 | **19** | 0 |
| M30 — Workforce leave requests (/workforce/leave-requests) | 5 | 1 | 7 | **13** | 0 |
| M31 — Workforce award preview (/workforce/award-preview) | 5 | 1 | 5 | **11** | 0 |
| M32 — Workforce payroll configuration (/workforce/payroll-configuration) | 5 | 1 | 5 | **11** | 0 |
| M33 — Workforce payroll export (/workforce/payroll-export) | 5 | 1 | 5 | **11** | 0 |
| M34 — Workforce work settings (/workforce/work-settings) | 5 | 1 | 6 | **12** | 0 |
| M35 — Workforce employment engagements (/workforce/employment-engagements) | 6 | 2 | 9 | **17** | 0 |
| M36 — Manager roster hub (/manager/roster) | 7 | 3 | 8 | **18** | 0 |
| M37 — Explore home (/explore) | 9 | 5 | 14 | **28** | 0 |
| M38 — Explore blog (/explore/blog) | 5 | 1 | 5 | **11** | 0 |
| M39 — Explore news (/explore/news) | 5 | 1 | 5 | **11** | 0 |
| M4 — Forgot password (/forgot-password) | 5 | 1 | 5 | **11** | 0 |
| M40 — Explore learning (/explore/learning) | 5 | 1 | 5 | **11** | 0 |
| M41 — Explore article (/explore/article/[slug]) | 5 | 1 | 5 | **11** | 0 |
| M42 — Explore hubs (/explore/hubs) | 5 | 1 | 5 | **11** | 0 |
| M43 — Explore organisation (/explore/organization/[slug]) | 5 | 1 | 5 | **11** | 0 |
| M44 — Explore talent board (/explore/talent-board) | 6 | 2 | 8 | **16** | 0 |
| M45 — Marketplace home (/marketplace) | 7 | 3 | 9 | **19** | 0 |
| M46 — Marketplace item detail (/marketplace/items/[id]) | 6 | 2 | 8 | **16** | 0 |
| M47 — My listings (/marketplace/mine) | 6 | 2 | 7 | **15** | 0 |
| M48 — Marketplace exchanges (/marketplace/exchanges) | 6 | 2 | 7 | **15** | 0 |
| M49 — New listing wizard (/marketplace/new) | 10 | 6 | 16 | **32** | 0 |
| M5 — Reset password (/reset-password) | 5 | 1 | 3 | **9** | 0 |
| M50 — Ethical marketplace access (/marketplace/ethical/access) | 7 | 3 | 12 | **22** | 0 |
| M51 — Ethical inventory (/marketplace/ethical/inventory) | 8 | 4 | 14 | **26** | 0 |
| M52 — Ethical listings (/marketplace/ethical/listings) | 6 | 2 | 9 | **17** | 0 |
| M53 — Ethical transfers (/marketplace/ethical/transfers) | 8 | 4 | 16 | **28** | 0 |
| M54 — Finance home (/finance) | 5 | 1 | 6 | **12** | 0 |
| M55 — Finance BAS (/finance/bas) | 5 | 1 | 5 | **11** | 0 |
| M56 — Finance customers (/finance/customers) | 6 | 2 | 8 | **16** | 0 |
| M57 — Finance expenses (/finance/expenses) | 7 | 3 | 9 | **19** | 0 |
| M58 — Finance invoice history + payment (/finance/invoices/[id]/history, …/payment) | 7 | 3 | 10 | **20** | 0 |
| M59 — Finance items (/finance/items) | 6 | 2 | 7 | **15** | 0 |
| M6 — Verify OTP (/verify-otp) | 5 | 1 | 6 | **12** | 0 |
| M60 — Finance receipt (/finance/receipts/[id]) | 5 | 1 | 5 | **11** | 0 |
| M61 — Finance received (/finance/received) | 6 | 2 | 7 | **15** | 0 |
| M62 — Rewards pills (/rewards/pills) | 8 | 4 | 15 | **27** | 0 |
| M63 — Settings (mobile) (/settings/mobile) | 8 | 4 | 14 | **26** | 0 |
| M64 — Share saved (/share/saved) | 5 | 1 | 5 | **11** | 0 |
| M65 — Share scan (/share/scan) | 5 | 1 | 6 | **12** | 0 |
| M66 — Share worker (/share/worker) | 5 | 1 | 6 | **12** | 0 |
| M67 — Membership apply (/membership/apply/[token]) | 5 | 1 | 5 | **11** | 0 |
| M68 — Referee questionnaire (/referee/questionnaire/[token]) | 5 | 1 | 5 | **11** | 0 |
| M69 — Referee reject (/onboarding/referee-reject/[token]) | 5 | 1 | 5 | **11** | 0 |
| M7 — Mobile verify (/mobile-verify) | 5 | 1 | 5 | **11** | 0 |
| M70 — Profile network QR (/profile/network) | 5 | 1 | 7 | **13** | 0 |
| M71 — Profile ratings (/profile/ratings) | 7 | 3 | 11 | **21** | 0 |
| M72 — Owner setup onboarding (/setup/owner/onboarding) | 5 | 1 | 5 | **11** | 0 |
| M73 — Owner setup pharmacies (/setup/owner/pharmacies) | 5 | 1 | 5 | **11** | 0 |
| M74 — Not found redirect (+not-found) | 5 | 1 | 5 | **11** | 0 |
| M75 — Owner dashboard (/owner/dashboard) | 7 | 3 | 8 | **18** | 0 |
| M76 — Owner profile (/owner/profile) | 5 | 1 | 5 | **11** | 0 |
| M77 — Owner pharmacies (/owner/pharmacies) | 5 | 1 | 5 | **11** | 0 |
| M78 — Owner chain (/owner/chain) | 5 | 1 | 5 | **11** | 0 |
| M79 — Owner staff (/owner/staff) | 5 | 1 | 5 | **11** | 0 |
| M8 — Contact (/contact) | 5 | 1 | 3 | **9** | 0 |
| M80 — Owner locums (/owner/locums) | 5 | 1 | 5 | **11** | 0 |
| M81 — Owner subscription seats (/owner/subscription-seats) | 6 | 2 | 7 | **15** | 0 |
| M82 — Owner onboarding (/owner/onboarding) | 5 | 1 | 5 | **11** | 0 |
| M83 — Owner post-shift (/owner/post-shift) | 10 | 6 | 15 | **31** | 0 |
| M84 — Owner More (/owner/more) | 10 | 6 | 15 | **31** | 0 |
| M85 — Organisation dashboard (/organization/dashboard) | 5 | 1 | 5 | **11** | 0 |
| M86 — Organisation profile (/organization/profile) | 5 | 1 | 5 | **11** | 0 |
| M87 — Organisation invite (/organization/invite) | 5 | 1 | 6 | **12** | 0 |
| M88 — Organisation pharmacies (/organization/pharmacies) | 5 | 1 | 5 | **11** | 0 |
| M89 — Organisation billing (/organization/profile?billing=1) | 5 | 1 | 6 | **12** | 0 |
| M9 — Notifications (/notifications) | 5 | 1 | 6 | **12** | 0 |
| M90 — Organisation More (/organization/more) | 5 | 1 | 5 | **11** | 0 |
| M91 — Admin home (/admin) | 11 | 7 | 17 | **35** | 0 |
| M92 — Admin pharmacies (/admin/pharmacies) | 5 | 1 | 5 | **11** | 0 |
| M93 — Admin More (/admin/more) | 5 | 1 | 5 | **11** | 0 |
| M94 — Worker home (/pharmacist/dashboard, /otherstaff/dashboard) | 10 | 6 | 16 | **32** | 0 |
| M95 — Worker profile pharmacist (/pharmacist/profile) | 11 | 7 | 10 | **28** | 0 |
| M96 — Worker profile other staff (/otherstaff/profile) | 12 | 8 | 11 | **31** | 0 |
| M97 — Worker availability (/pharmacist/availability) | 7 | 3 | 7 | **17** | 0 |
| M98 — Worker publish availability (/pharmacist/publish-availability) | 5 | 1 | 5 | **11** | 0 |
| M99 — Worker roster (/pharmacist/roster) | 5 | 1 | 5 | **11** | 0 |
| W1 — Received ratings (/dashboard/ratings) | 6 | 4 | 13 | **23** | 0 |
| W10 — Pills (/dashboard/rewards/pills) | 5 | 3 | 16 | **24** | 0 |
| W11 — Alerts (/dashboard/alerts) | 4 | 2 | 7 | **13** | 0 |
| W12 — Timesheets (/dashboard/workforce/timesheets) | 5 | 3 | 14 | **22** | 0 |
| W13 — Leave balances (/dashboard/workforce/leave-balances) | 5 | 3 | 12 | **20** | 0 |
| W14 — Manager leave (/dashboard/workforce/leave) | 5 | 3 | 10 | **18** | 0 |
| W15 — Workforce settings (/dashboard/workforce/settings) | 6 | 4 | 14 | **24** | 0 |
| W16 — My hours (/dashboard/my-hours) | 4 | 2 | 8 | **14** | 0 |
| W17 — My leave (/dashboard/my-leave) | 4 | 2 | 6 | **12** | 0 |
| W18 — Admin invitations (/dashboard/admin-invitations) | 4 | 2 | 10 | **16** | 0 |
| W19 — Pharmacy hub (/dashboard/pharmacy-hub) | 5 | 3 | 8 | **16** | 0 |
| W2 — Shift completion reviews (/dashboard/shift-reviews) | 4 | 2 | 7 | **13** | 0 |
| W20 — Kiosk (/kiosk) | 5 | 3 | 9 | **17** | 0 |
| W21 — Kiosk link (/kiosk-link) | 3 | 1 | 6 | **10** | 0 |
| W22 — Attendance PIN (/attendance-pin) | 3 | 1 | 6 | **10** | 0 |
| W23 — Logout (/dashboard/<role>/logout) | 3 | 1 | 4 | **8** | 0 |
| W24 — Not found (*) | 3 | 1 | 4 | **8** | 0 |
| W25 — Owner overview (/dashboard/owner) | 4 | 2 | 7 | **13** | 0 |
| W26 — Owner onboarding (/dashboard/owner/onboarding) | 5 | 3 | 11 | **19** | 0 |
| W27 — My pharmacies (/dashboard/owner/manage-pharmacies) | 5 | 3 | 9 | **17** | 0 |
| W28 — My chain (/dashboard/owner/manage-pharmacies/my-chain) | 3 | 1 | 4 | **8** | 0 |
| W29 — Roster (/dashboard/owner/manage-pharmacies/roster) | 5 | 3 | 9 | **17** | 0 |
| W3 — Team cover (/dashboard/team-cover) | 6 | 4 | 14 | **24** | 0 |
| W30 — Post shift wizard (/dashboard/owner/post-shift) | 9 | 7 | 17 | **33** | 0 |
| W31 — Shift center (/dashboard/owner/shift-center/:section) | 6 | 4 | 10 | **20** | 0 |
| W32 — Invoice list (/dashboard/owner/invoice) | 3 | 1 | 4 | **8** | 0 |
| W33 — Invoice new (/dashboard/owner/invoice/new) | 3 | 1 | 6 | **10** | 0 |
| W34 — Invoice detail (/dashboard/owner/invoice/:id) | 5 | 3 | 8 | **16** | 0 |
| W35 — Public shifts (/dashboard/owner/shifts) | 4 | 2 | 5 | **11** | 0 |
| W36 — Community shifts (/dashboard/owner/shifts/community) | 4 | 2 | 5 | **11** | 0 |
| W37 — Active shifts (/dashboard/owner/shifts/active) | 6 | 4 | 14 | **24** | 0 |
| W38 — Confirmed shifts (/dashboard/owner/shifts/confirmed) | 3 | 1 | 4 | **8** | 0 |
| W39 — History shifts (/dashboard/owner/shifts/history) | 3 | 1 | 4 | **8** | 0 |
| W4 — Offer requirements (/dashboard/offer-requirements/:id) | 5 | 3 | 10 | **18** | 0 |
| W40 — Shift detail (/dashboard/owner/shifts/:id) | 6 | 4 | 14 | **24** | 0 |
| W41 — Talent board (/dashboard/owner/interests) | 5 | 3 | 8 | **16** | 0 |
| W42 — Learning materials (/dashboard/owner/learning) | 3 | 1 | 4 | **8** | 0 |
| W43 — Chat (/dashboard/owner/chat) | 4 | 2 | 6 | **12** | 0 |
| W44 — Calendar (/dashboard/owner/calendar) | 2 | 0 | 3 | **5** | 0 |
| W45 — Organisation overview (/dashboard/organization) | 4 | 2 | 5 | **11** | 0 |
| W46 — Invite staff (/dashboard/organization/invite) | 4 | 2 | 12 | **18** | 0 |
| W47 — Admin overview (/dashboard/admin/:pharmacyId) | 3 | 1 | 8 | **12** | 0 |
| W48 — Admin manage pharmacies (/dashboard/admin/:pharmacyId/manage-pharmacies) | 4 | 2 | 6 | **12** | 0 |
| W49 — Staff overview (/dashboard/pharmacist) | 4 | 2 | 5 | **11** | 0 |
| W5 — My attendance (/dashboard/attendance) | 7 | 5 | 16 | **28** | 0 |
| W50 — Pharmacist onboarding V2 (/dashboard/pharmacist/onboarding) | 9 | 7 | 16 | **32** | 0 |
| W51 — My confirmed shifts (/dashboard/pharmacist/shifts/confirmed) | 3 | 1 | 4 | **8** | 0 |
| W52 — My history shifts (/dashboard/pharmacist/shifts/history) | 3 | 1 | 4 | **8** | 0 |
| W53 — Shift detail worker (/dashboard/pharmacist/shifts/:id) | 3 | 1 | 7 | **11** | 0 |
| W54 — Roster worker (/dashboard/pharmacist/shifts/roster) | 3 | 1 | 4 | **8** | 0 |
| W55 — Set availability (/dashboard/pharmacist/availability) | 5 | 3 | 9 | **17** | 0 |
| W56 — Memberships (/dashboard/pharmacist/memberships) | 4 | 2 | 10 | **16** | 0 |
| W57 — Other-staff onboarding V2 (/dashboard/otherstaff/onboarding) | 9 | 7 | 16 | **32** | 0 |
| W58 — Explorer onboarding V2 (/dashboard/explorer/onboarding) | 7 | 5 | 12 | **24** | 0 |
| W59 — Owner setup onboarding (/setup/owner/onboarding) | 5 | 3 | 9 | **17** | 0 |
| W6 — Attendance reviews (/dashboard/attendance/reviews) | 5 | 3 | 12 | **20** | 0 |
| W60 — Owner setup pharmacies (/setup/owner/pharmacies) | 4 | 2 | 6 | **12** | 0 |
| W61 — Referee questionnaire (/referee/questionnaire/:token) | 3 | 1 | 5 | **9** | 0 |
| W62 — Referee reject (/onboarding/referee-reject/:token) | 3 | 1 | 5 | **9** | 0 |
| W7 — Booking cancellations (/dashboard/booking-cancellations) | 5 | 3 | 16 | **24** | 0 |
| W8 — Replacement referral (/dashboard/booking-cancellation-referral) | 3 | 1 | 7 | **11** | 0 |
| W9 — Cancellation invoice (/dashboard/booking-cancellation-invoice) | 3 | 1 | 6 | **10** | 0 |

## Appendix A — Public screens (unaffected; `3:x` refs shown for completeness — they resolve)

| Screen | `3:x` fills | `3:x` strokes | `3:x` texts | `3:x` refs | Valid `2:x` |
|---|---:|---:|---:|---:|---:|
| P01 — Home (/) | 34 | 24 | 96 | 154 | 21 |
| P02 — Shifts board (/shifts/public-board) | 17 | 10 | 45 | 72 | 1 |
| P03 — Talent board (/talent/public-board) | 8 | 1 | 37 | 46 | 0 |
| P04 — Shared shift (/shifts/link) | 7 | 2 | 42 | 51 | 0 |
| P05 — Organisation profile (/organization/:slug) | 7 | 2 | 34 | 43 | 0 |
| P06 — Pricing (/pricing) | 8 | 3 | 57 | 68 | 3 |
| P07 — Organisation pricing (/pricing/organization) | 11 | 6 | 38 | 55 | 1 |
| P08 — Marketplace (/marketplace) | 13 | 6 | 53 | 72 | 5 |
| P09 — Add marketplace item (/marketplace/new) | 26 | 21 | 70 | 117 | 1 |
| P10 — My marketplace listings (/marketplace/mine) | 6 | 2 | 32 | 40 | 4 |
| P11 — My marketplace exchanges (/marketplace/exchanges) | 6 | 2 | 31 | 39 | 1 |
| P12 — Internal transfers (/marketplace/transfers) | 7 | 3 | 32 | 42 | 1 |
| P13 — Catalogue suggestions (/marketplace/catalogue) | 5 | 1 | 30 | 36 | 1 |
| P14 — Marketplace listing detail (/marketplace/items/:id/:slug) | 6 | 0 | 45 | 51 | 1 |
| P15 — Private ethical exchange (/marketplace/medicines) | 4 | 0 | 29 | 33 | 1 |
| P16 — Ethical marketplace (/marketplace/ethical) | 5 | 1 | 29 | 35 | 1 |
| P17 — Ethical access (/marketplace/ethical/access) | 7 | 2 | 32 | 41 | 1 |
| P18 — Ethical inventory (/marketplace/ethical/inventory) | 5 | 1 | 29 | 35 | 1 |
| P19 — Ethical my listings (/marketplace/ethical/listings) | 5 | 1 | 28 | 34 | 1 |
| P20 — Ethical new listing (/marketplace/ethical/listings/new) | 5 | 1 | 28 | 34 | 1 |
| P21 — Ethical transfers (/marketplace/ethical/transfers) | 5 | 1 | 30 | 36 | 1 |
| P22 — Community hubs (/hubs) | 4 | 0 | 27 | 31 | 1 |
| P23 — Hub detail (/hubs/:hub) | 8 | 3 | 37 | 48 | 0 |
| P24 — Hub post (/hubs/posts/:id) | 7 | 3 | 32 | 42 | 1 |
| P25 — Blog (/blog) | 14 | 9 | 42 | 65 | 2 |
| P26 — Blog article (/blog/:slug) | 6 | 2 | 32 | 40 | 3 |
| P27 — News (/news) | 14 | 9 | 42 | 65 | 2 |
| P28 — News article (/news/:slug) | 6 | 2 | 32 | 40 | 3 |
| P29 — Learning (/learning) | 5 | 1 | 32 | 38 | 3 |
| P30 — Paediatric calculator (/calculator) | 12 | 7 | 51 | 70 | 2 |
| P31 — Login (/login) | 10 | 6 | 36 | 52 | 2 |
| P32 — Register (/register) | 10 | 6 | 40 | 56 | 1 |
| P33 — Email OTP verify (/otp-verify) | 6 | 1 | 27 | 34 | 2 |
| P34 — Mobile verify (/mobile-verify) | 6 | 1 | 29 | 36 | 0 |
| P35 — Mobile checkout return (/mobile-checkout-return) | 6 | 1 | 28 | 35 | 0 |
| P36 — Password reset request (/password-reset) | 6 | 1 | 27 | 34 | 1 |
| P37 — Set new password (/reset-password/:uid/:token) | 6 | 1 | 28 | 35 | 0 |
| P38 — Terms of service (/terms-of-service) | 4 | 0 | 30 | 34 | 0 |
| P39 — Privacy policy (/privacy-policy) | 4 | 0 | 53 | 57 | 1 |
| P40 — Account deletion (/account-deletion) | 6 | 0 | 41 | 47 | 0 |
| P41 — Contact (/contact) | 6 | 1 | 32 | 39 | 0 |
| P42 — Publishing workspace (/content) | 11 | 5 | 38 | 54 | 0 |
| P43 — Accept invite (/content/invite/:token) | 6 | 1 | 28 | 35 | 0 |
| P44 — Share QR (/share/:code) | 7 | 2 | 30 | 39 | 0 |
| P45 — Membership apply (/membership/apply) | 6 | 1 | 28 | 35 | 1 |
| P46 — Referee questionnaire (/referee/:token) | 6 | 1 | 29 | 36 | 0 |
| P47 — Referee reject (/referee/:token/decline) | 6 | 1 | 29 | 36 | 0 |
| P48 — Dashboard gate (/dashboard) | 6 | 1 | 30 | 37 | 0 |
| P49 — 404 (not found) | 6 | 1 | 28 | 35 | 0 |

## Appendix B — Method notes and limitations

- **Mock re-execution:** the 65 Wave-3 screen scripts were run in Node against a mock `figma` API that
  implements only what the scripts call (`createFrame/Text/Rectangle/Ellipse/Page`, `getNodeByIdAsync`
  returning mock component sets, `getVariableByIdAsync` returning a stub, `setBoundVariableForPaint`
  pass-through, `loadFontAsync`). Every `bindFill`/`bindStroke` call was recorded with its `VariableID`
  and the screen under construction (tracked via page appends). 14 repair scripts could not run in the
  mock (they walk real trees); they were verified by grep instead — they contain **zero** variable
  bindings except `w3-p01-repair6.js` (Public file, `3:x`, valid there). Counts are therefore
  **as-built binding calls**; they match the live file wherever cross-checked (M2: mock 15 dead —
  5 frame/ellipse fills + 2 strokes + 7 texts — vs live XML node inventory and the inspect dumps).
- **Figma MCP allowance:** one `get_variable_defs` call hit the Education-plan tool-call limit
  mid-audit; later calls (screenshots, `get_variable_defs`) succeeded, so the limit appears to be a
  rolling cap, not a hard stop. No audit conclusion depends on a call that failed.
- **Not verified in this audit:** the full Public-file collection inventory (names/IDs per collection);
  the exact `color/bg/page` ID (`2:119` inferred from bracketing); the `3:23` mapping; whether the
  Dashboard file's `color/bg/subtle` exists under its own ID (resolve by name at repair time). None of
  these affects the scope verdict.
- **Screenshots viewed in this audit:** P01 (Public, correct), M2 / M15 / M19 (Dashboard mobile, black),
  W30 (Dashboard web, black except SideNav/TopBar + 2 rebound cards), M112 (rebound control, correct).
  Prior screenshot verification reused: M21 + M2 (missing-screens builder), W30/M83 before-state
  (role-lock builder).
