# Design review (trio-a) — PUBLIC batch P01–P49 — head 567ff208

- **File:** ChemistTasker — Public, `vEWO5rnUbT3nrjBQsH99TY`, page "01 — Public screens" (`16:2`)
- **Scope:** P01–P49 (49 screens), design only (trio-a: impeccable + taste-skill + brand-identity-skill)
- **Review head:** `567ff208` (PR #283, branch `phase3/acceptance-20261202`)
- **Reviewer:** design-review subagent (read-only in Figma; no edits made)
- **Date:** 2026-12-02
- **Method:** per-screen inventory via a read-only `use_figma` script (3 batches, all 49 screens returned; 257 local variables in file): fonts, fills (bound variable vs literal hex), gradients, image fills, logo nodes, sample-name texts. `get_variable_defs` and `get_screenshot` were **blocked by the Figma MCP Education-plan rate limit** (see §4) — no screenshot was obtained in this pass, and variable *values* could not be re-read. Token-value evidence therefore rests on the prior verified read-backs recorded in `state-tokens-decided.json` and `violet-scale.md` (246 vars, 0 broken aliases, `color/brand/primary` Light = #421CAD, verified 2 Dec 2026), plus the bound-variable *names* observed on every screen in this pass.
- **Sources read:** `full-pass/delta-567ff208.md` §3.6/§4 (P14), `full-pass/tip-update-p14-m47.md`, `NOTES-for-review.md` §2/§5, `state-wave3.json` P01–P49 entries, `manifest-public.md`, `violet-scale.md`, `state-tokens-decided.json`, brand guide §3 (type scale) / §4 (tokens).

## Verdict

**48 PASS, 1 CONDITIONAL PASS (P14 — passes on design; see F-01 note), 0 FAIL.**

No screen fails a hard design check. The hard checks all pass file-wide:

- **Set A navy applied** — `brand/navy` is the most-used brand variable (222 uses); navy header/footer/CTA grounds throughout; no purple/magenta gradient look (0 gradient fills on any of the 49 screens).
- **Decided tokens only** — every non-white fill/stroke/text-fill on all 49 screens resolves to a named variable (`color/text/primary|secondary|muted`, `color/bg/surface|subtle|input`, `color/border/default|input`, `brand/navy|violet|magenta|cyan`, `color/brand/primary-soft`, `color/tone/violet-bg`, `color/brand/success`). No old code colour appears anywhere (`#5222B8`, `#D600C8`, `#00BDD2`, `#008DDB`, `#06214A` — zero occurrences as literals).
- **Fonts** — Inter (body) + Outfit (display) only, on all 2,293 text nodes. No other family anywhere.
- **Logo** — every screen carries 2 nodes named `logo` (header + footer, 180×40 on P14); no screen is missing the logo.
- **Library components** — every screen uses instances (2–12 per screen, 5 on P14); P14's two report buttons resolve to `Button/Secondary` main component `9:62` (per tip-update read-back).

The findings below are all Low/Medium, pre-existing or systematic — none is a regression from the tip update, and none blocks the batch. The one tip-change screen, P14, is design-clean (see §3).

## Per-screen table

| Screen | Node | Verdict | Findings |
|---|---|---|---|
| P01 — Home (/) | 16:3 | PASS | F-02 (12.5 px ×9), F-03 (Outfit 36 H1), F-04 (white fills ×32), F-05 (no real photos), O-01 |
| P02 — Shifts board | 21:26 | PASS | F-02 (×1), F-03 (Outfit 36 ×1, Outfit 22 ×1), F-04 (×15), F-05 |
| P03 — Talent board | 22:44 | PASS | F-03 (Outfit 36 ×1, Outfit 22 ×1), F-04 (×17), F-05, F-06 (sample names — known) |
| P04 — Shared shift | 32:143 | PASS | F-03 (Outfit 36 ×1, Outfit 22 ×1), F-04 (×14), F-05 |
| P05 — Organisation profile | 32:214 | PASS | F-03 (Outfit 36 ×1, Outfit 22 ×2), F-04 (×9), F-05 |
| P06 — Pricing | 22:205 | PASS | F-02 (×1), F-03 (Outfit 36 ×3), F-04 (×14), F-05 |
| P07 — Organisation pricing | 32:274 | PASS | F-03 (Outfit 36 ×1), F-04 (×11), F-05 |
| P08 — Marketplace | 32:372 | PASS | F-02 (×2), F-03 (Outfit 36 ×1, Outfit 22 ×1), F-04 (×22), F-05 |
| P09 — Add marketplace item | 33:194 | PASS | F-03 (Outfit 36 ×1), F-04 (×28), F-05 |
| P10 — My marketplace listings | 34:208 | PASS | F-02 (×1), F-03 (Outfit 36 ×1), F-04 (×11), F-05 |
| P11 — My marketplace exchanges | 34:275 | PASS | F-02 (×1), F-03 (Outfit 36 ×1), F-04 (×10), F-05 |
| P12 — Internal transfers | 34:335 | PASS | F-03 (Outfit 36 ×1), F-04 (×9), F-05 |
| P13 — Catalogue suggestions | 34:402 | PASS | F-03 (Outfit 36 ×1), F-04 (×9), F-05 |
| P14 — Marketplace listing detail | 35:261 | CONDITIONAL PASS | §3 — design-clean; F-04 (×17); screenshot not obtainable this pass (rate limit), so visual render not re-verified by this reviewer (tip-update's own screenshot check stands as the visual evidence) |
| P15 — Private ethical exchange | 35:338 | PASS | F-02 (×1), F-03 (Outfit 36 ×1), F-04 (×10), F-05 |
| P16 — Ethical marketplace | 36:277 | PASS | F-02 (×1), F-03 (Outfit 36 ×1), F-04 (×11), F-05 |
| P17 — Ethical access | 36:345 | PASS | F-02 (×1), F-03 (Outfit 36 ×1), F-04 (×9), F-05 |
| P18 — Ethical inventory | 36:422 | PASS | F-02 (×1), F-03 (Outfit 36 ×1), F-04 (×10), F-05 |
| P19 — Ethical my listings | 36:475 | PASS | F-02 (×1), F-03 (Outfit 36 ×1), F-04 (×9), F-05 |
| P20 — Ethical new listing | 36:526 | PASS | F-02 (×1), F-03 (Outfit 36 ×1), F-04 (×9), F-05 |
| P21 — Ethical transfers | 36:592 | PASS | F-02 (×1), F-03 (Outfit 36 ×1), F-04 (×9), F-05 |
| P22 — Community hubs | 37:338 | PASS | F-02 (×1), F-03 (Outfit 36 ×1), F-04 (×12), F-05 |
| P23 — Hub detail | 37:412 | PASS | F-03 (Outfit 36 ×1), F-04 (×11), F-05 |
| P24 — Hub post | 37:489 | PASS | F-03 (Outfit 36 ×1), F-04 (×10), F-05 |
| P25 — Blog | 38:386 | PASS | F-02 (×2), F-03 (Outfit 36 ×1), F-04 (×13), F-05 |
| P26 — Blog article | 38:550 | PASS | F-03 (Outfit 36 ×1), F-04 (×10), F-05 |
| P27 — News | 38:468 | PASS | F-02 (×2), F-03 (Outfit 36 ×1), F-04 (×13), F-05 |
| P28 — News article | 38:607 | PASS | F-03 (Outfit 36 ×1), F-04 (×10), F-05 |
| P29 — Learning | 40:402 | PASS | F-03 (Outfit 36 ×1), F-04 (×14), F-05 |
| P30 — Paediatric calculator | 40:494 | PASS | F-02 (×2), F-03 (Outfit 36 ×1), F-04 (×14), F-05 |
| P31 — Login | 24:113 | PASS | F-04 (×13), F-05, F-07 (#D9D9D9 rect ×1) |
| P32 — Register | 24:198 | PASS | F-04 (×12), F-05, F-07 (#D9D9D9 rect ×1) |
| P33 — Email OTP verify | 41:450 | PASS | F-04 (×9), F-05 |
| P34 — Mobile verify | 41:512 | PASS | F-04 (×8), F-05 |
| P35 — Mobile checkout return | 41:573 | PASS | F-04 (×9), F-05 |
| P36 — Password reset request | 41:626 | PASS | F-04 (×8), F-05 |
| P37 — Set new password | 41:681 | PASS | F-04 (×8), F-05 |
| P38 — Terms of service | 43:496 | PASS | F-03 (Outfit 36 ×1), F-04 (×9), F-05 |
| P39 — Privacy policy | 42:494 | PASS | F-03 (Outfit 36 ×1), F-04 (×19), F-05 |
| P40 — Account deletion | 43:545 | PASS | F-03 (Outfit 36 ×1), F-04 (×15), F-05 |
| P41 — Contact | 43:613 | PASS | F-03 (Outfit 36 ×1), F-04 (×10), F-05 |
| P42 — Publishing workspace | 43:689 | PASS | F-03 (Outfit 36 ×1), F-04 (×13), F-05 |
| P43 — Accept invite | 43:757 | PASS | F-04 (×8), F-05 |
| P44 — Share QR | 43:807 | PASS | F-04 (×8), F-05 |
| P45 — Membership apply | 43:860 | PASS | F-04 (×8), F-05 |
| P46 — Referee questionnaire | 43:931 | PASS | F-04 (×8), F-05 |
| P47 — Referee reject | 43:997 | PASS | F-04 (×8), F-05 |
| P48 — Dashboard gate | 43:1053 | PASS | F-04 (×8), F-05 |
| P49 — 404 (not found) | 43:1105 | PASS | F-04 (×8), F-05 |

All 49 screens are 1440 px wide, heights 777–4340 px. All use only Inter + Outfit; all have 0 gradient fills; all have exactly 2 `logo` nodes and exactly 2 image fills (see F-05).

## Findings list

### F-01 — P14 Report listing: design-clean, visual re-check not possible this pass — Low
- **Screen:** P14 (35:261, 1440×1609 — matches tip-update: was 1440×1129, now 1609).
- **Evidence (metadata, this pass):** 56 text nodes, all Inter/Outfit (`Inter Regular 14` ×26, `Inter Semi Bold 14` ×11, `Inter Medium 15` ×5, `Inter Semi Bold 15` ×4, `Inter Medium 14` ×3, `Inter Regular 13` ×4, `Outfit SemiBold 28` ×1, `Outfit SemiBold 20` ×1, `Inter Medium 13` ×1) — no off-scale size on P14. Fills bound to `color/bg/subtle`, `color/bg/surface`, `color/border/default`, `color/text/primary|secondary|muted`, `brand/navy`, `brand/violet`, `color/tone/violet-bg` — the report section uses the same `color/bg/subtle` card treatment as the Enquiry CTA card, per the tip-update. 5 instances; both report buttons resolve to `Button/Secondary` main component `9:62` (tip-update read-back). No gradients, no literal colours except white frames (F-04). Copy in the tip-update is verbatim from delta §3.6 (all six error strings, success string, "Sending report…", "No photo available").
- **Design judgement:** the new section is visually consistent with the rest of P14 — same card, same button component, same type ramp. The manual textarea rectangle (not `Form/TextArea`) is the correct call: the library component carries fixed "Notes" / "0 / 500" copy that would be wrong for a 2,000-char report form with no counter.
- **Caveat:** this reviewer could not screenshot P14 (rate limit, §4), so the render was not re-verified here. The tip-update's own screenshot check ("section renders correctly — both secondary buttons, label, empty textarea, no clipping or overlap") stands as the visual evidence. A fixer needs no action; a later gate with Figma access should take one P14 screenshot for the record.

### F-02 — Off-scale size: Inter Semi Bold 12.5 px (eyebrow/label text) — Low
- **Screens:** 17 — P01 (×9), P02, P06, P08 (×2), P10, P11, P15, P16, P17, P18, P19, P20, P21, P22, P25 (×2), P27 (×2), P30 (×2). 29 texts total.
- **Evidence:** brand guide §3.1 web scale has no 12.5 px step — the nearest steps are `caption` Inter 500 12 px and `label-sm` Inter 600 13 px (eyebrows/overlines). 12.5 px is a systematic builder choice (one size, one weight, one role — almost certainly the eyebrow style), consistent wherever it appears, so it reads as a deliberate style, not drift. It is also below the guide's "never set body copy below 14 px on web" floor — but these are labels/eyebrows, not body copy, so the floor does not apply.
- **Recommendation:** decide once at library level — either add a 12.5 px eyebrow step to the type scale or reset these 29 texts to `label-sm` 13 px. Do not fix screen by screen.

### F-03 — Off-scale display sizes: Outfit SemiBold 36 px (page H1) and 22 px — Low
- **Screens:** Outfit 36 ×1 on 35 screens (every screen with a hero H1 except P14, P31–P37, P43–P49 — P14's H1 is Outfit 28; P06 has ×3); Outfit 22 ×1 on P02, P03, P04, P08, ×2 on P05.
- **Evidence:** brand guide §3.1 web scale has no 36 px or 22 px step (`display-lg` 44, `headline-lg` 32, `headline-md` 28, `headline-sm` 24, `title-lg` 20, `title-md` 18). The 36 px H1 is the file-wide hero-title size — a deliberate, consistent choice (builder notes in `state-wave3.json` record the 36 px H1 as an explicit decision, split across two lines where it exceeds the hero column). 22 px appears only as a single secondary heading on five board/profile screens.
- **Recommendation:** library-level decision only — either record 36 px (and 22 px) as approved display steps or move H1s to 44/32. Not a per-screen fix, and not a FAIL: hierarchy is consistent and the sizes sit correctly between the scale steps.

### F-04 — 583 literal white (`#FFFFFF`) frame fills, file-wide — Low
- **Screens:** all 49 (8–32 per screen; P01 ×32, P09 ×28, P08 ×22, P39 ×19, P14 ×17).
- **Evidence:** the only literal hex on any screen besides F-07 is `FRAME:#FFFFFF`. These are unbound white fills on frames — almost certainly `figma.createFrame()`'s default white fill left in place, where the bound token would be `color/bg/surface` (white). Visually identical to the token; the violation is rule-level ("variables only"), not visual.
- **Recommendation:** a single library/hygiene pass to bind white frame fills to `color/bg/surface` (or record white as an approved default). Not per-screen work, and it does not change any render.

### F-05 — No real photographs anywhere in the public file (known item, carried) — Medium
- **Screens:** all 49, worst on P01 (hero + community), P02/P03 (board art), P08 (marketplace hero), P22 (hubs).
- **Evidence (this pass):** every screen has **exactly 2 image fills and exactly 2 `logo` nodes** — i.e. the only images in the file are the header/footer logos. A hero, board-art or community photo would need a third image fill; none exists on any screen. This corroborates NOTES-for-review §2 ("Real hero/community photos still tint panels with captions — upload the real repo assets … where the screen uses them").
- **Design judgement (taste-skill):** this is the single biggest design gap in the batch. The public site is a Persuade surface — its hero, community and marketplace sections are built to show real pharmacy people and real gear, and tinted panels with captions read as placeholder, not product. Per taste-skill house rules, every visual must render as a real photograph, never an empty/tinted ground.
- **Recommendation:** upload the real repo assets (`pharmacist-priya.jpg`, `pharmacist-mina.jpg`, `pharmacist-rahul.jpg`, `personas/pharmacy-team.png`, `marketplace/marketplace-hero.png`) into the photo panels, viewing each asset file first; never fake a photo. Pre-existing, not a tip regression; needs Eslam's asset call per NOTES §2 (finish the mirror first, then go through the notes together).

### F-06 — P03 sample profile names (known item, carried) — Low
- **Screen:** P03 (22:44).
- **Evidence:** talent-card instance texts "Sara Ahmed", "Mina", "Rahul", "Priya" — the code's sample profiles. NOTES §2 already flags this: "P03 sample profile names stay flagged until live data is captured; do not invent identities. W41/M44 talent example uses Sara Ahmed, the code's sample profile — same flag."
- **Recommendation:** no action in this pass; carry until live capture. Do not invent replacement identities.

### F-07 — One literal `#D9D9D9` grey rectangle on P31 and P32 — Low
- **Screens:** P31 (24:113), P32 (24:198), 1 each.
- **Evidence:** the only non-white literal hex in the file. `#D9D9D9` is Figma's default grey — a placeholder rectangle (most likely an avatar/illustration placeholder in the auth cards).
- **Recommendation:** bind to a token (`color/bg/subtle` or a placeholder token) or replace with the intended content when the auth art is decided. Trivial; fix with F-04.

### O-01 — Observation (not a finding): Outfit is SemiBold 600 throughout, never Bold 700
- **Screens:** all 49 (198 Outfit texts, all SemiBold 600).
- **Evidence:** brand guide §3.1 specifies display at Outfit 700, but the code (`public/theme.ts`) sets headings at Outfit 600, and the manifest records headings as Outfit 600. Figma follows the code.
- **Judgement:** not a FAIL — Figma matches the shipped code, which governs. If the brand guide's 700 is the intent, that is a code + Figma decision to take together, not a per-screen fix. Recorded so the discrepancy is not lost.

### Not verified in this pass (rate limit — see §4)
- **Variable values:** could not re-read `get_variable_defs`; token *values* (navy #021F4C, violet #421CAD, magenta #CD06BA, teal #01C2D9, blue #028DE0, violet/400 #997AE0) are taken from the 2 Dec verified read-backs. Bound-variable *names* on all 49 screens are consistent with those values, and no literal brand colour appears.
- **Violet/400 text rule:** the inventory aggregates bound-variable use per screen but does not separate text-fill use from shape-fill use, so whether any body text sits on violet/400 could not be checked this pass. No `violet/400` variable name appears in the bound-var list at all (only `color/tone/violet-bg` ×10 and `color/brand/primary-soft` ×32) — but those could alias it. A follow-up pass with Figma access should check text fills against violet/400 specifically.
- **Text styles:** whether the sizes in F-02/F-03 come from library text styles or are ad-hoc could not be checked (same rate limit).
- **Visual render / clipping / overlap:** no screenshot was obtained for any screen. The inventory cannot detect clipped or overflowing text. Prior passes screenshot-verified P01, P02, P03, P06, P31, P32 (state-wave3 gates) and P14 (tip-update); the remaining screens' renders are unverified by screenshot in any pass this reviewer can cite.
- **Copy verbatim:** spot-check only — P14's report copy matches delta §3.6 verbatim (via tip-update read-back); full copy verification across P01–P49 is the copy/humanizer reviewer's job (trio-c), not this design pass. No non-verbatim copy was spotted in the metadata (no text content was dumped except sample names).
- **Dark mode:** not checkable without mutating variable modes (known item, NOTES §2).
- **Contradictions / P10:** unchanged by the tip (delta §5); recorded only, per instructions. No screen in this batch touches a contradiction surface.

## Method note (for the parent / fixers)

- Inventory script: `/tmp/inv-batch1.js`, `/tmp/inv-batch2.js`, `/tmp/inv-batch3.js` (read-only `use_figma`, page `16:2`, all 49 screen nodes from `state-wave3.json`); results in `/tmp/inv-b1-result.json`, `/tmp/inv-b2-result.json`, `/tmp/inv-b3-result.json`. Raw MCP outputs in `/tmp/inv-b1.json` … `/tmp/inv-b3.json`.
- The first full-file inventory call exceeded the 48 KB return limit (52,389 bytes) and was split into three batches — no data lost; all 49 screens returned, none missing.
- Figma MCP calls are the bottleneck, not the review: 3 inventory calls succeeded, then `get_variable_defs` and `get_screenshot` hit the Education-plan rate limit. Paused 90 s, retried once (still limited), paused 300 s and retried the P14 screenshot once — see §4 for the outcome.

## §4 — Rate-limit log

| Call | Result |
|---|---|
| `use_figma` inventory batch 1 (17 screens) | OK |
| `use_figma` inventory batch 2 (17 screens) | OK |
| `use_figma` inventory batch 3 (15 screens) | OK |
| `get_variable_defs` (public file) | Rate-limited (Education plan) |
| — pause 90 s, retry `get_variable_defs` | Still rate-limited |
| `get_screenshot` P14 (35:261, maxDimension 2048) | Rate-limited |
| — pause 300 s, retry `get_screenshot` P14 | Still rate-limited (final attempt; no further Figma calls made — do not hammer). P14's visual evidence remains the tip-update's own screenshot check. |

**Addendum:** the 300 s retry confirmed the limit is still in force. No screenshots were obtained in this pass, and no further Figma calls were made after that final retry.

## Counts

- Screens reviewed: 49/49 (metadata). Screenshots obtained: 0 (rate limit).
- PASS: 48. CONDITIONAL PASS: 1 (P14 — design-clean, render not re-verified here). FAIL: 0.
- Findings: 7 (F-01…F-07) + 1 observation (O-01). Severities: Medium ×1 (F-05, pre-existing known item), Low ×6. No High/Critical. No tip regressions.
- Text nodes checked: 2,293 (Inter 2,095 / Outfit 198). Gradient fills: 0. Literal brand colours: 0. Logo nodes: 98 (2/screen). Image fills: 98 (2/screen — logos only, see F-05).
