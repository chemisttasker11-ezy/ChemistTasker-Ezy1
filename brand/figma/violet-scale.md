# ChemistTasker — Violet scale re-derivation (Wave 2, Step 1)

**Status:** DONE — applied to both Figma files and verified by read-back, 2 Dec 2026.
**Ruled by:** Eslam, 2 Dec 2026 — re-derive the violet scale around the logo violet #421CAD.
**Scope:** Figma variables only. No GitHub work, no code changes.

**Files (both live, same variable structure):**
- Public: "ChemistTasker — Public", fileKey `vEWO5rnUbT3nrjBQsH99TY`, Foundations page `3:136`, body node `3:138`.
- Dashboard + Mobile: "ChemistTasker — Dashboard + Mobile", fileKey `v27mvg0NQIkUEWwxCAz7jG`, Foundations page `2:253`, body node `2:255`.
- Account: `asy019@mhs.uwks.ac.id`, team "asy019's team", planKey `team::1676332297458910093` (verified via `whoami`).
- Untouched: "ChemistTasker Dashboard - Copy -" (`m4xv4a7c2wruhlYK4RyCXe`) and "ChemistTasker — Home (Trial)" (`VJPsyF0fDNqrGvgFdVEeuA`).
- No approval card blocked any write; all `use_figma` calls returned success immediately.

## Head update (recorded 2 Dec 2026, 08:55 AEST — does NOT change this scale work)

PR #281 (`grill/orchestra-package-candidate`) head **moved from `3b33d6a6` to `59685a8dc36acbcc31b11e03dbc820966ae92274`**, verified live on GitHub 2 Dec 2026 08:55 AEST. That SHA is now the **LOCKED build head for Waves 2–3**, recorded in `locked-head.json`. Do not switch heads again. The violet scale lives in Figma, not in the code head, so this derivation and the Figma writes below are unaffected. (Wave 1 manifests and `pr281-delta.md` were computed at `3b33d6a6`; the Wave 2/3 coordinator must diff `3b33d6a6` → `59685a8d` for screen-affecting changes — not this step's work.)

## 1. The 10-step table

Old scale SUPERSEDED. New 600 is exactly #421CAD.

| Step | Old hex | New hex | OKLCH lightness old → new | White text on step (ratio, pass/fail vs 4.5:1) | Ink #16283F text on step (ratio, pass/fail vs 4.5:1) |
|---|---|---|---|---|---|
| violet/50 | #F8F5FE | #ECEAF3 | 0.9750 → 0.9412 | 1.19:1 FAIL | 12.51:1 PASS |
| violet/100 | #EFE7FF | #E2DDF4 | 0.9414 → 0.9084 | 1.32:1 FAIL | 11.27:1 PASS |
| violet/200 | #E0D3FC | #D2CAF2 | 0.8902 → 0.8582 | 1.56:1 FAIL | 9.56:1 PASS |
| violet/300 | #CCB6F5 | #BDAEEB | 0.8164 → 0.7847 | 2.02:1 FAIL | 7.39:1 PASS |
| violet/400 | #AA81E9 | #997AE0 | 0.6853 → 0.6526 | 3.38:1 FAIL | **4.41:1 FAIL** |
| violet/500 | #7D45CB | #6C40C2 | 0.5280 → 0.4964 | 6.67:1 PASS | 2.23:1 FAIL |
| violet/600 | #5222B8 | **#421CAD** | 0.4255 → 0.3930 | 10.49:1 PASS | 1.42:1 FAIL |
| violet/700 | #40168F | #320E85 | 0.3534 → 0.3208 | 13.66:1 PASS | 1.09:1 FAIL |
| violet/800 | #32116F | #260965 | 0.2990 → 0.2666 | 16.04:1 PASS | 1.08:1 FAIL |
| violet/900 | #210B4E | #170445 | 0.2365 → 0.2046 | 18.43:1 PASS | 1.24:1 FAIL |

Text-use rule that follows: **white text** on 500–900 only; **ink text** on 50–300 only; **violet/400 is now fills/borders only** (see §3).

## 2. Computation method (OKLCH — computed, not eyeballed)

Script: `_build/derive_violet_scale.py` (saved; re-runnable).

- Colour space: **OKLCH** (perceptual lightness L, chroma C, hue H).
- Anchor: #421CAD → OKLCH L 0.3930, C 0.2061, H 283.53°. Old 600 #5222B8 → L 0.4255, C 0.2120, H 288.18°.
- **Lightness:** `L_new(step) = L_old(step) + (L_anchor − L_old600)` — a uniform shift of **−0.0325** applied to every step. This preserves **every step-to-step lightness gap of the old ramp exactly** while landing 600 on the anchor's lightness. (Preserving L exactly at every step AND hitting the anchor exactly is impossible — the anchor is darker than old 600 — so the gaps, i.e. the progression, are what is preserved.)
- **Chroma:** `C_new(step) = C_anchor × (C_old(step) / C_old600)` — the old ramp's chroma shape, scaled so 600 lands exactly on the anchor's chroma.
- **Hue:** `H_new(step) = H_anchor + (H_old(step) − H_old600)` — the old ramp's hue drift relative to its 600 (old ramp drifts ~301° at 50 → ~288° at 600 → ~290° at 900), re-centred on the anchor's 283.53°.
- **600 pinned:** new 600 is exactly #421CAD (the derivation reproduces it to <1 LSB; pinned for exactness).
- **Gamut:** no step needed gamut clipping (all in-sRGB after derivation).
- **Implementation validation (in the script, asserted before use):** pure blue #0000FF → L 0.452, C 0.313, H 264.1 (expected ~0.452 / ~0.313 / ~264); white → L 1, C 0; round-trip #421CAD → #421CAD. A first hand-typed forward OKLab matrix was **wrong** (it gave hue ~102° for a violet and near-grey output) and was **discarded, not patched silently**; the forward matrix is obtained by numerically inverting the published inverse matrix (Ottosson).

## 3. Contrast (WCAG 2.2 — same method as brand v2 guide §4.3)

Relative luminance per WCAG 2.2, ratio = (lighter + 0.05) / (darker + 0.05). Pass is **4.5:1 for body text**. Checked for every step: white #FFFFFF text and ink #16283F text (the product's body-text colour). Full numbers are in the table in §1.

**Contrast failure — not hidden:** **violet/400 is the one step where text use regresses.** Old #AA81E9 accepted ink text at 4.99:1 (PASS); new #997AE0 fails ink at **4.41:1** (by 0.09) and fails white at 3.38:1. Cause: the −0.0325 lightness shift darkens 400 just past the ink-text threshold. Consequence: **violet/400 is now decoration/fill/border only — no body text on it in either colour.** Everything else keeps its old text role: white text passes on 500–900 (and improves at 600: 10.49:1 vs old 9.21:1, matching brand guide §4.3's 10.49:1), ink text passes on 50–300.

**Dark-mode note:** Dark `color/brand/primary` aliases violet/400, so it now resolves to new #997AE0. On the dark page ground #08111F it is **5.60:1 PASS** (was 6.33:1 for #AA81E9 — lower, still passing). White text on it is 3.38:1 FAIL, same as before (old #AA81E9 was 2.99:1 on white per guide §4.3) — Dark primary is a text-on-dark-ground / fill colour, not a white-text ground. No change in role.

## 4. Primary resolution — verified by read-back (both files)

No alias was edited: `color/brand/primary` already aliased violet/600 (Light) / violet/400 (Dark), and `primary-pressed` already aliased violet/700 (Light) / violet/500 (Dark). The values follow the scale. Read-back after the write (cross-collection alias chains resolved through each target's own mode):

| Semantic | Light | Dark |
|---|---|---|
| color/brand/primary | **#421CAD** (→ violet/600) ✓ | #997AE0 (→ violet/400) |
| color/brand/primary-pressed | #320E85 (→ violet/700) | #6C40C2 (→ violet/500) |
| color/brand/primary-soft | #E2DDF4 (→ violet/100) | #AA81E9 (→ alpha/primary-soft-dark, unchanged) |
| color/brand/accent-strong | #3C18A8 (→ violet/accent-strong, unchanged) | #B9A5F5 (→ violet/accent-strong-dark, unchanged) |

## 5. Violet-derived variables

Re-derivation test (scripts `_build/derive_violet_derived.py`, `_build/fit_derived_models.py`): a variable is re-derived only if OKLCH-lerp **and** HSL-lerp between its bracketing old scale steps both explain its old value within **≤3 LSB per channel** and agree on the new value. The OKLCH-offset model was tried and **rejected as a test** — it is exact by construction (it just restates the value as an offset), so it cannot discriminate anything.

### Changed (2)

| Variable | Old | New | Evidence |
|---|---|---|---|
| tone/violet-bg | #EFE9FD | #E3DEF4 | Bracket 50–100, t=0.904; both interpolation models explain old value within 2 LSB and agree on #E3DEF4 |
| tone/violet-border | #D5C8FA | #C9BEEF | Bracket 200–300, t=0.414; OKLCH fit 3 LSB, HSL fit 2 LSB; both models agree on #C9BEEF |

### Left unchanged, with reason (6)

| Variable | Value | Reason |
|---|---|---|
| violet/accent-strong | #3C18A8 | Interpolation does not explain it (11 LSB error in both models) — hand-picked, not ramp-derived. No mapping in the brand CSS. Contrast still fine: 11.12:1 on white. |
| tone/violet-fg | #3C18A8 | Same value, same reason (11 LSB). Still passes its role: 11.12:1 on white, 8.48:1 on new tone/violet-bg #E3DEF4 (was 9.40:1 on old bg). |
| tone/violet-fg-dark | #C6B6F7 | Fit error 5 LSB — outside the ≤3 LSB bar. No CSS mapping. Still passes: 10.30:1 on dark page #08111F. |
| violet/accent-strong-dark | #B9A5F5 | Fit error 6 LSB — outside the bar. No CSS mapping. Still passes: 8.79:1 on dark page #08111F. |
| alpha/tone-violet-bg-dark | #8B6CF0 | Fit error 18 LSB — clearly not ramp-derived. No CSS mapping. Background tint, no text role. |
| alpha/primary-soft-dark | #AA81E9 | Exactly equals old violet/400 (0 LSB) — but it equals the **decided `--ct-dark-primary` token** (brand guide §4.5, 6.33:1 on #08111F). The scale move does not override a decided CSS token. Consequence: it no longer equals violet/400 (new #997AE0). Dark `primary-soft` still resolves to it (#AA81E9). |

## 6. persona/ui/* — kept as-is (22 vars)

NOT touched. Reason: six personas need six distinguishable accents; the five brand colours cannot cover owner vs admin distinctly. Verified unchanged by read-back in both files (Figma names are `persona/*`; values match `state-tokens-decided.json`): owner-accent #4F46E5, pharmacist-accent #0EA5E9, otherstaff-accent #22C55E, explorer-accent #F97316, organization-accent #0369A1, admin-accent #6366F1, plus soft/text/text-dark variants (owner-soft #EEF2FF, owner-text #4F46E5, owner-text-dark #C6B6F7; pharmacist-soft #E0F2FE, pharmacist-text #0369A1, pharmacist-text-dark #7DD3FC; otherstaff-soft #DCFCE7, otherstaff-text #17663A, otherstaff-text-dark #8EE0B3; explorer-soft #FFEDD5, explorer-text #C2410C, explorer-text-dark #FDBA74; organization-text #0369A1, organization-text-dark #8CC6F5; admin-text #4338CA, admin-text-dark #A5B4FC).

## 7. Foundations frames (both files)

- The sentence that said the violet scale "is unchanged … needs a design decision" was **replaced** with: "The violet 50–900 scale: DECIDED 2 Dec 2026 by Eslam — re-derived around logo violet #421CAD (see the Violet scale record below). The old scale is SUPERSEDED."
- Appended to the body text: the full old → new table, the OKLCH method line, the contrast summary (including the violet/400 regression), the primary resolutions, the derived-variable changes/kept record, and the persona/ui/* kept record.
- Body node: 1,990 → 3,678 chars, height 660 → 968, width 1,100 (both files identical).
- Verified: body contains "DECIDED 2 Dec 2026" and "SUPERSEDED"; it no longer contains "is unchanged:".

## 8. Validation after the change (both files, by read-back)

| Check | Public | Dashboard + Mobile |
|---|---|---|
| Total variables | 246 | 246 |
| Brand / Color / Spacing / Radius / Typography | 112 / 63 / 8 / 12 / 51 | 112 / 63 / 8 / 12 / 51 |
| Broken aliases | 0 | 0 |
| color/brand/primary (Light) resolves to | #421CAD | #421CAD |
| color/brand/primary (Dark) resolves to | #997AE0 | #997AE0 |
| Violet/50–900 values | all 10 new values confirmed | all 10 new values confirmed |
| persona/* (22 vars) | unchanged | unchanged |

Variable IDs changed (Brand collection, mode `2:0` "Value" — the scale is shared across Color Light/Dark, so one write per step covers both modes): violet/50 `VariableID:2:12`, /100 `2:13`, /200 `2:14`, /300 `2:15`, /400 `2:16`, /500 `2:17`, /600 `2:18`, /700 `2:19`, /800 `2:20`, /900 `2:21`; tone/violet-bg `VariableID:2:52`, tone/violet-border `VariableID:2:54`. Color alias IDs: Public primary `VariableID:3:17`, primary-pressed `3:18`; Dashboard primary `VariableID:2:134`, primary-pressed `2:135` (aliases untouched).

## 9. Open items / follow-ups (not this step's work)

- **Violet/400 text regression (§3):** 400 is now fills/borders only. Any component using violet/400 (or Dark primary) with body text needs a check in the Wave 2 library build — Dark primary at 5.60:1 on #08111F still passes as text on a dark ground, but white text on it fails.
- **Code wiring (Step 5 read-back item, pre-existing):** Figma now differs from `brandIdentity.ts` at PR #281 — the code still has the old scale. Wiring back into code means updating `brandIdentity.ts` and the mobile tokens that mirror it, at the locked head `59685a8d`. The brand guide §4.5 MD3 `primaryContainer` mapping (`#EFE9FD`) now points at the old tone/violet-bg; it follows the new #E3DEF4.
- **Unchanged derived tints (§5)** remain on the old violet family (e.g. accent-strong #3C18A8 sits between new 600 #421CAD and new 700 #320E85 — harmonious, no action needed unless a designer rules otherwise).
