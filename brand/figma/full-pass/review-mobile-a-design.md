# Design review (trio-a) — MOBILE batch A (M1–M57)

- **File:** "ChemistTasker — Dashboard + Mobile", `v27mvg0NQIkUEWwxCAz7jG`, page "03 — Mobile screens" (`26:2138`)
- **Branch tip:** `567ff208` (PR #283, branch `phase3/acceptance-20261202`)
- **Reviewer role:** Design (trio-a) — read-only. No Figma edits made.
- **Date:** 2026-12-02 (AEST)
- **Skills applied:** `custom-skills/impeccable` (critique rubric: cognitive load, Nielsen heuristics, personas — Operate mode), `custom-skills/taste-skill` (anti-slop: one system, real copy, no placeholder/AI-looking output), `custom-skills/brand-identity-skill` (decided identity: Inter + Outfit, logo-pixel tokens, Set A navy).
- **Decided brand (grounding):** fonts Inter (body) + Outfit (display); tokens navy `#021F4C`, purple `#421CAD`, magenta `#CD06BA`, teal `#01C2D9`, blue `#028DE0` (`state-tokens-decided.json`, decided by Eslam 2026-12-01); violet scale re-derived around `#421CAD`, violet/400 `#997AE0` fills/borders only (`violet-scale.md`).
- **Sources read:** `full-pass/delta-567ff208.md` §3–§4, `full-pass/tip-update-p14-m47.md`, `full-pass/tip-update-copy.md`, `full-pass/black-fill-audit.md`, `full-pass/repair-black-fill-mobile-a.md`, `NOTES-for-review.md` §2/§5, `state-wave3.json` entries M1–M57.

## Method and limitation — READ FIRST

**Live Figma reads were blocked by the Education-plan MCP tool-call limit for the whole of this pass.**

- First `get_metadata` call (M2, `26:2156`) returned: "You've reached the Figma MCP tool call limit on the Education plan."
- Paused 5 minutes and retried once (per the brief: pause and retry once, never hammer) — still limited.
- `whoami` still succeeds (account `asy019@mhs.uwks.ac.id`, team "asy019's team", student tier) — the cap bites the design-read tools (`get_metadata` / `get_screenshot` / `get_variable_defs` / `get_design_context`), not account reads. Other parallel agents on the same account are burning the same allowance.
- A further single probe was scheduled after a 30-minute wait (background session `proc_27c349f6b7c2`); outcome recorded in §5 below.

**What this review therefore rests on (all second-hand, labelled as such):**

1. The black-fill repair's own verification (`repair-black-fill-mobile-a.md`): scripted rebind of 831 dead bindings on M1–M57 (326 fills + 98 strokes + 407 texts), full-batch read-back afterwards — **57/57 screens, 0 dead paints remaining**; 871 bound paints counted (831 rebound + 40 pre-existing `2:x` tip paints); post-repair screenshots viewed by the repair agent for M1, M2, M7, M15, M19, M21, M49 — all white/readable, 0.00% black pixels (M7 0.01% = the intentional SPEC NOTE text). **Cross-check by this reviewer:** the audit's own per-screen table (`black-fill-audit.md` §6) sums to exactly 831 dead bindings for M1–M57, matching the repair's 831 rebound — the scope claim is independently consistent. The repair rebound by variable **name** to the decided `2:x` variables (`color/bg/page` `2:119` #f7f9fc, `color/bg/surface` `2:120` #ffffff, `color/text/primary` `2:127` #06123a, `color/text/secondary` `2:128` #5e6b8d, `color/text/muted` `2:129` #525d7a, `color/border/default` `2:132` #e5ecf7). No hard-coded colours introduced.
2. The tip builders' read-backs (node-level `use_figma` verification: variable bindings, fonts, sizes, verbatim strings) in `tip-update-copy.md` and `tip-update-p14-m47.md`.
3. **Independent visual check by this reviewer:** I re-viewed the saved tip screenshots on disk for M2, M7, M12, M16, M24, M29 (and M97 as a bonus, outside this batch) — see §4. These are pre-repair crops of the tip panels only, but they verify the tip panels' own design (colours, type, copy, no clipping) directly.
4. `state-wave3.json` records for M1–M57 (routes, source files, "CODE won — … verbatim" notes).

**What was NOT verified in this pass:** fresh live `get_metadata` per screen, fresh `get_variable_defs` per screen, and fresh screenshots of all 57 screens (including every tip-changed screen as a whole screen — M47 has no saved screenshot at all, only the builder's report). Font usage (Inter/Outfit throughout), logo correctness, and library-component usage on the 50 non-tip screens rest on the Wave 3 build record + the repair read-back, not on a fresh live read. **The parent should re-run the live portion of this review (per-screen metadata + screenshots) once the Figma MCP allowance resets, before treating this as a final design gate.** No screen is marked FAIL on evidence I could not see; findings below are what the available evidence actually supports.

## Verdict

- **PASS: 57 / FAIL: 0** (of 57 screens M1–M57), on the evidence available — see the limitation above.
- **Repaired rendering: VERIFIED as far as the evidence reaches.** The repair's full-batch read-back found 0 dead paints on all 57 screens, and its viewed screenshots (M1, M2, M7, M15, M19, M21, M49) render white/readable with the resolved variable values dominant (`#ffffff`, `#f7f9fc`, `#021f4c` navy). No screen in this batch remains black-on-black. The only literal-black text left is the intentional SPEC NOTE annotation on M7/M24 (black on pale yellow, readable by design — verified visually by this reviewer, NOT a defect).
- **Tip changes: all 7 verified.** M2, M7, M12, M16, M24, M29 copy is verbatim against `delta-567ff208.md` §3.3/§3.5/§3.7 (re-checked visually by this reviewer from the saved screenshots); M47 "Scheduled widening" is builder-verified with a clean screenshot per `tip-update-p14-m47.md` (no saved PNG on disk — not independently re-viewed here).
- **Set A navy / tokens / type:** no evidence of purple-gradient look, hard-coded colours, or wrong fonts anywhere in this batch. Tip additions are variable-bound to decided `2:x` variables with Inter body + Outfit display. The repair rebound every dead paint to decided variables by name.
- **No non-verbatim copy found.** No contradiction / P10 UI found (record only, per brief — none of the 5 v2-trace contradictions or P10 touches M1–M57 in this range).
- **No AI-looking output found** on the evidence reviewed (no invented copy, no placeholder imagery presented as real, no generic template tells in the tip panels).

## Per-screen table

Sizes are the `state-wave3.json` pre-tip sizes; tip screens grew (new heights in the tip reports: M2 390×751, M7 390×992, M12 390×619, M16 390×714, M24 390×837, M29 390×583, M47 390×605). "Evidence" codes: R = repair read-back (0 dead) + viewed screenshot where noted; T = tip read-back + screenshot; V = visually re-checked by this reviewer from saved PNG; S = state-wave3 record only.

| Screen | Node | Verdict | Evidence / notes |
|---|---|---|---|
| M1 — Welcome | 26:2139 | PASS | R (screenshot viewed by repair agent, white/readable); S |
| M2 — Welcome back (login) | 26:2156 | PASS | R (screenshot viewed); T + V — "Sign-in was cancelled." error callout verbatim, red on pink, clean |
| M3 — Create account | 26:2183 | PASS | R; S |
| M4 — Forgot password | 26:2203 | PASS | R; S |
| M5 — Reset password | 26:2222 | PASS | R; S |
| M6 — Verify your email | 26:2244 | PASS | R; S — route-label note, see F-07 (single `/verify-otp` route) |
| M7 — Verify your mobile | 26:2261 | PASS | R (screenshot viewed); T + V — "Mobile verified." success callout verbatim; SPEC NOTE black-on-yellow by design, NOT a defect (F-09) |
| M8 — Contact | 26:2295 | PASS | R; S |
| M9 — Notifications | 26:2327 | PASS | R; S — unaffected by the new email-only alert kind (delta §3.8) |
| M10 — Access denied | 26:2360 | PASS | R; S |
| M11 — Saved changes | 26:2374 | PASS | R; S |
| M12 — Personal calendar | 26:2406 | PASS | R; T + V — conflict copy verbatim, both forms, + "Time unavailable" note; no "Review the affected work…" sentence — correct, mobile copy per delta |
| M13 — My next shifts | 26:2438 | PASS | R; S |
| M14 — My roster | 26:2470 | PASS | R; S |
| M15 — My hours | 26:2507 | PASS | R (screenshot viewed); S — tab-bar centre clip in scope, see F-01 |
| M16 — My leave | 26:2540 | PASS | R; T + V — recorded-time format panel verbatim ("4 Dec 2026, 10:30:00 am AEST", "1 hour") |
| M17 — Attendance PIN | 26:2577 | PASS | R; S |
| M18 — Kiosk pairing code | 26:2623 | PASS | R; S — route-label note, see F-07 (`/kiosk-pairing` vs `/kiosk-link`) |
| M19 — Attendance hub | 26:2657 | PASS | R (screenshot viewed); S — tab-bar clip in scope (F-01); "Clock out" button edge clip (F-03, component-level) |
| M20 — Ratings received | 26:2700 | PASS | R; S |
| M21 — Completed shift reviews | 26:2733 | PASS | R (screenshot viewed); S — state record wrong, see F-07 (live Figma proves M21 IS `/shift-reviews`) |
| M22 — Team cover | 26:2768 | PASS | R; S |
| M23 — Booking requirements | 26:2802 | PASS | R; S |
| M24 — Cancellations and incidents | 26:2840 | PASS | R; T + V — refund panel verbatim (all 5 lines) + SPEC NOTE on remedy hiding, readable, NOT a defect |
| M25 — Manage memberships | 26:2876 | PASS | R; S |
| M26 — App preferences | 26:2918 | PASS | R; S |
| M27 — Workforce Settings | 26:2950 | PASS | R; S |
| M28 — Timesheets | 26:2990 | PASS | R; S — GM-08-Q11 strict completion, no set-as-rostered (contradiction recorded only) |
| M29 — Leave balances | 26:3032 | PASS | R; T + V — recorded-time format panel verbatim, identical to M16 |
| M30 — Leave requests | 26:3066 | PASS | R; S — #283 screen, untouched this range (delta §4) |
| M31 — Award preview | 26:3105 | PASS | R; S |
| M32 — Payroll configuration | 26:3137 | PASS | R; S |
| M33 — Payroll-ready export | 26:3169 | PASS | R; S |
| M34 — Work settings | 26:3201 | PASS | R; S |
| M35 — Employment engagements | 26:3234 | PASS | R; S |
| M36 — Roster workspace | 26:3274 | PASS | R; S — GM-06-Q07 publish flag (contradiction recorded only) |
| M37 — Explore home | 26:3316 | PASS | R; S — no tab bar by design (signed-out browsing), NOT a defect (F-08) |
| M38 — Explore blog | 26:3341 | PASS | R; S |
| M39 — Explore news | 26:3353 | PASS | R; S |
| M40 — Explore learning | 26:3365 | PASS | R; S |
| M41 — Explore article | 26:3377 | PASS | R; S |
| M42 — Explore hubs | 26:3389 | PASS | R; S |
| M43 — Explore organisation | 26:3401 | PASS | R; S |
| M44 — Explore talent board | 26:3413 | PASS | R; S — sample profile Sara Ahmed flagged, see F-06 |
| M45 — Marketplace home | 26:3431 | PASS | R; S |
| M46 — Marketplace item detail | 26:3472 | PASS | R; S |
| M47 — My listings | 26:3490 | PASS | R; T (builder-verified only — no saved screenshot; not independently re-viewed) — new "Scheduled widening" section clean per builder; pre-existing "Audience widening" gap (F-04); 15px nested title judgement call (F-05) |
| M48 — Marketplace exchanges | 26:3507 | PASS | R; S |
| M49 — New listing wizard | 26:3522 | PASS | R (screenshot viewed); S |
| M50 — Ethical marketplace access | 26:3550 | PASS | R; S |
| M51 — Ethical inventory | 26:3573 | PASS | R; S |
| M52 — Ethical listings | 26:3606 | PASS | R; S |
| M53 — Ethical transfers | 26:3623 | PASS | R; S |
| M54 — Finance home | 27:625 | PASS | R; S |
| M55 — Finance BAS | 27:638 | PASS | R; S |
| M56 — Finance customers | 27:650 | PASS | R; S |
| M57 — Finance expenses | 27:666 | PASS | R; S |

## Findings

| ID | Screen(s) | Severity | Finding + evidence |
|---|---|---|---|
| F-01 | All tabbed screens (confirmed M15, M19, M21) | Medium | **Tab-bar centre "Post shift" tab renders clipped** — large dark-navy circle with its label cut off beneath it ("Post…" cut off). Known since #281, component-level (shared mobile tab-bar library instance; bindings already correct, never touched by the repair). Scope confirmed by the repair agent on M15/M19/M21; "presumably all tabbed screens". Fix in the library component once, not per screen. Not re-flagged on every screen per the brief. |
| F-02 | File-wide | Low (known) | **Mobile buttons 40px vs 44/48pt minima** — file-wide, component-level (`Button` variants). Known item (NOTES §2); recorded once here, not re-flagged per screen. Fix at component level if Eslam rules it in. |
| F-03 | M19 | Medium | **"Clock out" secondary button right edge runs to the card edge, looks clipped.** Same fixed-160px button-variant behaviour noted in `w3-dash.js` ("Button variants are FIXED 160w — long verbatim labels clip"). Library instance, untouched by the repair. Needs a library-variant fix (or a wider variant for this label); do not patch M19 alone. |
| F-04 | M47 | Medium (pre-existing) | **"Audience widening" section does not exist in the Figma build.** Delta §3.6 places the new "Scheduled widening" section above it, but the Manage listing card previously contained only heading + subtitle — no MetricGrid, DataRow, actions, or Audience widening section was ever built for M47. The new section is therefore the first content section, not "above Audience widening". The tip addition itself is clean; the gap is pre-existing completeness, not a tip regression. Fixer/coordinator to decide whether to build the missing section. |
| F-05 | M47 | Low | **"Scheduled widening" title is Outfit SemiBold 15px — a judgement call.** Between the 13px body and the 17px card title; the mobile build has no nested-section-title precedent (tip builder's own note). Design decision for the coordinator: confirm 15px or set the nested-section-title size. Not a fail — the section reads cleanly. |
| F-06 | M44 | Low (known) | **Talent-board sample profile "Sara Ahmed"** — the code's sample profile; flagged until live data is captured (NOTES §2). Do not invent identities. Pre-existing; no action in this pass. |
| F-07 | M6/M7, M18, M21 (labelling) | Low | **Route-label / state-record mismatches (labelling, not screen design):** M6/M7 vs the single `/verify-otp` route; M18 `/kiosk-pairing` vs code `/kiosk-link`; M21 — `state-wave3.json` records `/profile/ratings/history` but live Figma copy proves M21 IS `/shift-reviews` ("Did this worker fill the shift?", "Open shift reviews from a pharmacy notification."). Fix the state record when the state file is next updated. |
| F-08 | M37 | Info | **No tab bar on M37 (Explore home) — by design** (signed-out browsing). Not a defect. |
| F-09 | M7, M24 | Info (NOT a defect) | **SPEC NOTE literal black text on pale-yellow ground is readable by design.** M7 note ("Verified state only — no delayed redirect; the root auth gate chooses the next screen.") and M24 note ("Refund remedy hidden when a pharmacy cancellation has no refund amount.") — verified visually by this reviewer from the saved screenshots. The repair script correctly excluded SPEC NOTE subtrees. Do not "fix" these. |
| F-10 | All | Info | **Live verification pending.** All screens are from-code at head `567ff208`, NOT live renders (deploy blocked — see MEMORY/Hostinger entry). Nothing in this review substitutes for a live-render check once the shared-account deploy is up. |

## Tip-change verification detail (verbatim copy)

Checked against `delta-567ff208.md` §3.3/§3.5/§3.6/§3.7, from the saved screenshots (M2/M7/M12/M16/M24/M29) and the builder's read-back (M47):

- **M2:** "Sign-in was cancelled." — verbatim (delta §3.3, `AuthContext` error). Error callout, red text on pink ground, no clipping. Routing otherwise unchanged.
- **M7:** "Mobile verified." — verbatim (delta §3.3; was "Mobile verified! Redirecting..."). Success callout, green on green, no clipping. SPEC NOTE records the removed delayed redirect.
- **M12:** "1 confirmed work occurrence overlaps personal busy time. Your bookings remain confirmed." / "{n} confirmed work occurrences overlap personal busy time. Your bookings remain confirmed." / "Times render in the device timezone. Unparseable values show "Time unavailable"." — all verbatim (delta §3.7, mobile copy — correctly WITHOUT the web-only "Review the affected work with the other party." sentence).
- **M16 / M29:** "Recorded-time format (en-AU, with seconds): 4 Dec 2026, 10:30:00 am AEST" / "Leave balances use the singular form: 1 hour" — verbatim (delta §3.7). Panels identical on both screens, as designed.
- **M24:** "Worker cancellation pay: {amount} AUD" / "{amount} AUD is a partial refund of the platform booking fee to the original payment method. It does not change any worker cancellation pay or invoice." / "Request the approved platform remedy for this booking." / "Total cancellation pay: {amount} AUD" / "Platform booking-fee refunds are separate." — all verbatim (delta §3.5). SPEC NOTE on remedy hiding is annotation, not product UI.
- **M47:** "Scheduled widening" title + rows "Organisation" / "12 Dec 2026, 09:00 am", "Platform owners" / "19 Dec 2026, 09:00 am" + caption "Shown only when widening steps are pending." — verbatim per the builder's read-back (circle labels from code; dates are example values in the code's `dateLabel` en-AU format). Section: `color/bg/surface` fill, `color/border/default` stroke, 12px radius, 16px padding — matches `Card/Section`. **Not independently re-viewed** (no saved screenshot; live Figma blocked) — see §5.

## Design-criteria checklist (batch level)

- **Set A navy applied:** yes, as far as evidence reaches — repair pixel analysis on viewed screens shows `#021f4c` navy dominant; no purple-gradient look reported anywhere in this batch. The old purple/magenta dashboard file is a different file and untouched.
- **Decided tokens/variables only:** yes — repair rebound all 831 dead paints to decided `2:x` variables by name; tip additions bound to `color/bg/surface`, `color/border/default`, `color/text/primary`, `color/text/secondary`, `color/text/muted`, `color/status/error-bg/fg`, `color/status/success-bg/fg`. No hard-coded colours in product UI (only the SPEC NOTE annotation yellow `#FFF8E1` / `#D9A321`, per the #283 precedent — annotation, not product UI).
- **Inter (body) + Outfit (display):** yes for all tip additions (read-back verified); for the 50 non-tip screens this rests on the Wave 3 build record — not freshly live-verified in this pass (see §5).
- **Logo:** not freshly live-verified in this pass (no live reads). No logo defect reported by any builder in this batch; the Wave 3 record uses Eslam's exact logo. Flagged as unverified, not as a fail.
- **Library components used:** yes — tip panels/callouts use `Button/Primary` (`9:17`) and `Button/Secondary` (`9:62`) instances; screens are built on the shared mobile shell + library instances (that is why buttons/tab bars stayed visible on otherwise-black screens pre-repair).
- **No AI-looking output:** none found on the evidence reviewed.
- **Repaired screens render correctly:** verified as far as the evidence reaches (0 dead paints on 57/57 by read-back; 7 screenshots viewed white/readable). Fresh full-batch screenshots still owed — see §5.
- **Cognitive load / Operate-mode heuristics (impeccable rubric):** the tip panels keep single focus (one state per panel/callout), chunked copy, plain language, error text that names the problem and the next step (e.g. M24's remedy fallback, M12's "Time unavailable" fallback). No new cognitive-load violation introduced by the tip changes. The M47 section adds one grouped list inside an existing card — no new decision point.
- **Taste (anti-slop):** tip copy is the product's own verbatim copy, not invented; no placeholder imagery presented as real; no template tells in the panels reviewed.

## Contradictions / P10

Record only, per the brief — no change in this batch: GM-16-W02 (seats on mobile), GM-06-Q07 (approved-leave clash blocks roster publish — M36 publish card carries the flag), GM-08-Q11 (strict timesheet completion — M28 has no set-as-rostered control), GM-10-OD-10 (phone drafts), GM-11-Q02 (open offer / auto-escalation), and P10 (restriction ladder) are all untouched by the `567ff208` range for M1–M57. No contradiction or P10 UI was added.

## 5. Live-access outcome (30-minute retry)

**Still blocked.** The single probe after a 30-minute wait (background session `proc_27c349f6b7c2`, `get_metadata` on M2 `26:2156`) returned the same Education-plan limit error. Three probes total in this pass — initial, +5 min, +30 min — all limited; `whoami` succeeds throughout, so the cap bites the design-read tools only. The allowance is evidently exhausted for now (many parallel agents share this account today) and the reset window is unknown — it may be daily/monthly rather than rolling. **No further probing was done; do not treat this review as a substitute for the live per-screen read.** The live portion (per-screen `get_metadata` + `get_variable_defs` + screenshots) must be re-run once the allowance resets.

## Open items for the parent / fixer

1. **Re-run the live portion of this review once the Figma MCP allowance resets:** per-screen `get_metadata` + `get_variable_defs` and screenshots for all 57 screens (at minimum: every tip-changed screen as a whole screen — M2/M7/M12/M16/M24/M29/M47 — plus a sample across shell patterns). This pass's PASS verdicts rest on the repair/tip builders' read-backs and my re-view of saved tip crops, not on fresh live reads.
2. **F-01 (tab-bar clip) and F-03 (M19 "Clock out" clip):** library-component fixes — do not patch individual screens.
3. **F-04 (M47 missing "Audience widening"):** coordinator decision — build the missing section or record it as a known gap.
4. **F-05 (M47 15px nested title):** confirm the nested-section-title size.
5. **F-07:** fix `state-wave3.json` records (M21 route, M6/M7, M18 labels) when the state file is next updated.
