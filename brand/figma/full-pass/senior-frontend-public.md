# Senior frontend review — PUBLIC batch P01–P49 (Stage 4)

- **File:** ChemistTasker — Public, `vEWO5rnUbT3nrjBQsH99TY`, page "01 — Public screens" (`16:2`)
- **Code head:** `f74eaa08db4fa1a8429b98ff9f7ce35780bd9214` (PR #283, branch `phase3/acceptance-20261202`)
- **Reviewer:** senior frontend reviewer (Stage 4). Read-only in the repo; no code changes. No edits to `state-wave3.json` / `locked-head.json`. No contradictions/P10 change. Dashboard file untouched. No image fill touched. No secret printed.
- **Date:** 2026-12-02 (AEST; session ran into 2026-12-03 UTC).
- **Inputs read first:** `review-public-design.md`, `review-public-uiux.md`, `review-public-copy.md`, `review-public-ux.md`, `review-public-marketer.md`, `tip2-update-p14.md`, `fix-public.md` (fully, incl. "Notable findings" and "Open items"), `NOTES-for-review.md` §6.
- **Method:** independent live re-verification in Figma via `use_figma` read-back scripts (4 verification scripts + 1 fix script + 1 verify/fix script), 13 screenshots viewed, plus GitHub reviewed reads at the full SHA `f74eaa08` for the highest-risk copy. Scripts: `full-pass/senior-pub-verify1.js`, `senior-pub-verify2.js`, `senior-pub-verify3.js`, `senior-pub-fix1.js`, `senior-pub-verify4.js`; screenshots: `full-pass/senior-pub-shot-a.js`, `senior-pub-shot-b.js` (decoded to `/tmp/verify-shots/`).

## Verdict: FAIL (bounded — 3 screens need the fixer)

46 of 49 screens pass. The batch cannot be called complete because the fixer's own P06 hero incident is **not resolved** and it also **broke P07**, plus P42 is missing a code state:

| Screen | Verdict | Reason |
|---|---|---|
| P06 — Pricing | **FAIL** | PublicHero missing entirely (see §1). Only the Vite section head is drawn. |
| P07 — Organisation pricing | **FAIL** (regression) | Hero shows P06's copy; hero buttons frame deleted (see §1). Was PASS before B3c. |
| P42 — Publishing workspace | **CONDITIONAL** | Main state correct; no-access state not drawn at all (see §2). |
| All other 46 screens | **PASS** | Including all 14 copy-FAIL screens and 8 of the 10 NOT VERIFIED screens, re-verified live below. |

The 7 small fixes I applied myself (§5) are all verified by read-back and, where visual, by post-fix screenshots. The remaining repair is fixer-scale (structural, cross-screen) and is specified precisely in §8 — it should be a quick pass, after which a short re-review of P06/P07/P42 only should close the batch.

## 1. The B3c incident — P06 hero missing, P07 hero corrupted (FAIL driver)

The fixer's report claims B3c "restored" the P06 hero (eyebrow + H1 + sub, verbatim) after script A wrongly deleted it as "metadata". **That restore never touched P06.** B3c (`fixpub-fix-b3c.js`) operates on node `32:288` as "hero" and `32:274` as "scr" — but `32:274` is **P07**, not P06 (P06's frame is `22:205`; its nodes are `22:xxx`). Live verification confirms it:

- **P06 now:** top-level children are `PublicHeader`, `header-divider`, `Section head` (1440×212 @y=73), `Pricing cards`, `Cancellation panel`, `PublicFooter`. The Section head's only texts are the Vite copy: chip "Simple choices", H1 "Choose how your pharmacy uses ChemistTasker." (Outfit SemiBold 28), sub "Start without a monthly subscription, reduce public shift fulfillment fees with an owner subscription, or talk to us about an organisation rollout. Pharmacy staff use ChemistTasker for free." Exact-text search across the whole P06 frame finds **no** "A little clarity. A better plan.", no "Explore the pricing options for your pharmacy and choose the right fit.", no "PEOPLE. PHARMACY. POSSIBILITY.". P06's cards are correctly equalised (574/574/574) — that part of the fix held.
- **Code truth (verified by me at `f74eaa08` via GitHub reviewed read):** `frontend_web/landing_next/app/(public)/pricing/page.tsx` renders `<PublicHero title="A little clarity. A better plan." description="Explore the pricing options for your pharmacy and choose the right fit."/>` + `<PublicEntry page="PricingPage"/>`; `public/hero.tsx` renders eyebrow + H1 + intro and **no buttons**. So the correct P06 shows the hero **above** the Vite section head. The fixer was right about the wrapper governing (same convention as P39/P40/P41) — the restore just landed on the wrong screen.
- **P07 now (live read-back):** frame `32:274` children are `PublicHeader`, `header-divider`, `Hero` (1440×248 @y=73), `What determines the plan`, `Enquiry form`, `PublicFooter`. Node `32:288` ("Hero") is a child of P07 and its only texts are P06's hero copy: "PEOPLE. PHARMACY. POSSIBILITY." / "A little clarity. A better plan." / "Explore the pricing options for your pharmacy and choose the right fit." Node `32:367` (P07's hero buttons frame) is **NOT FOUND (removed)** — B3c deleted it. "Compare standard plans" occurs nowhere on P07 any more; "Ask about organisation pricing" still occurs somewhere on P07 (location not pinned — it may be a form/link string), but the hero button frame is gone. P07's own hero H1/sub had already been deleted by script A as "metadata", so P07's hero is now entirely P06's copy with no CTAs.
- **What the fixer must do (§8, items 1–2):** (a) remove the 3 P06 texts from P07's Hero frame `32:288`, re-establish P07's own hero H1/sub + both buttons ("Ask about organisation pricing" / "Compare standard plans") from `OrganizationPricingPage.tsx`, restoring the frame height and sibling positions; (b) add the PublicHero (eyebrow + H1 + sub, no buttons) to P06 above the Section head, shifting siblings and growing the frame. Do not repeat the B3c node-ID mistake — verify the parent frame is `22:205` (P06) before editing.

## 2. P42 no-access state missing (CONDITIONAL)

The fixer claims the P42 rebuild includes both H1s ("Your publishing workspace" no-access / "A place for your perspective." main) plus access copy + "Request access" / "Sign in". Live substring search across the whole P42 frame (`43:689`) finds **none** of: "Your publishing workspace", "publishing workspace", "Request access", "ChemistTasker publishing", "Sign in". Only "A place for your perspective." (main state) is present, with tabs (Content/Moderation/Team), draft card ("Untitled draft" / "draft · {area}" / "Open document"), moderation/team panels and the empty state — all rendering cleanly (screenshot viewed). **The no-access state was not drawn.** Fixer to draw it from `app/content/workspace.tsx` (§8, item 3). This is a coverage gap, not a copy error — nothing drawn is wrong.

## 3. The 14 copy-FAIL screens — all re-verified PASS

Spot-checked live in Figma against code at `f74eaa08` (verbatim, no invented wording). Highest-risk items confirmed by my own GitHub reviewed reads at the full SHA; the rest confirmed by live Figma read-back against the fixer's code citations.

| Screen | Check | Result |
|---|---|---|
| P01 | Invented line cut to "Made for your role."; Owner persona detail drawn (heading, detail, 3 chips, 3 benefits, workspace title/desc, 3 steps, both CTAs) | PASS (screenshot: chips render; "Team" wrap fixed by me, §5) |
| P02 | Chips = Urgent only / Starts within 24 hours / Full-time / Part-time / Locum / Bulk (1 week+); empty state "No jobs found" drawn; no "Showing 1–1 of 1" | PASS (screenshot: all 6 chips fit, no clipping) |
| P09 | Step-8 buttons "Publish listing" / "Save as private draft"; signed-out gate + "Sign in to list"; no "Submit for review" / "Save draft" anywhere on screen | PASS |
| P10 | Submit "Publish listing" (instance `34:242`); signed-out "Sign in to manage your listings" (`34:247`); circle line with code labels (`34:240`) — the B1h coverage gap is closed | PASS |
| P11 | Exchange detail drawn ("Exchange conversations", "Write a private marketplace message", "Accept terms", "Propose terms" + terms-editor block) | PASS |
| P16 | All 4 Overview articles verbatim; v1 clause "Only deliberately published stock appears here." removed; Discovery request form drawn | PASS (screenshot: clean, no overlap) |
| P17 | Grant form drawn (legend, field, 7 checkboxes, "Create exact grant", success). Reviewer F-22–F-25 are indeed wrong (v1 governs — fixer correction confirmed: "PBS approval number", "Private supporting evidence" present; success "Application submitted for private review." found as quoted state line) | PASS |
| P18 | Barcode lookup + record-lot (4 fields) + CSV import forms drawn; "Reserve" gone | PASS (screenshot: clean) |
| P19 | Mine row + 4 buttons ("Owner publish", "Escalate to {label}", "Schedule {label}", "Withdraw"); button is "Prepare stock" | PASS |
| P20 | Composer fields drawn (legend, Mode, Amount AUD, Maximum audience, success); "Settlement is external." deleted | PASS |
| P21 | 5 action buttons + empty state "No transfer records for this pharmacy." | PASS |
| P31 | "Keep me signed in", "Forgot Password?", "Register"; 2FA card grown with method chips, "Verify and sign in", resend/unavailable lines | PASS (screenshot: clean; label wrap fixed by me, §5) |
| P32 | Submit "Register", link "Login", terms "I agree to the Terms of Service and Privacy Policy." | PASS |
| P45 | Pay note **verbatim vs code** — I fetched `frontend_web/src/pages/MembershipApplyPage.tsx` at `f74eaa08` and confirmed the full sentence character-for-character ("Favourite-list membership does not set a standing pay rate or payment method. Your private ChemistTasker Payment Profile remains the source of truth for TFN vs ABN. Each accepted shift freezes the final rate and routes TFN work to payroll/timesheet processing or verified ABN work to invoicing."). Invented subtitle deleted; route label `/membership/apply/:token` | PASS |
| P47 | H1 "Decline reference request", sub "Declining records that you will not provide this reference. The candidate will be notified." — **all decline strings confirmed in code** (`frontend_web/landing_next/shared/referees/RefereeRequest.tsx` at `f74eaa08`: "Declining records", "Confirm your decision", "Confirm decline", "Keep reviewing", "Open questionnaire instead", "The candidate will be notified", "Refresh request status" all present, 1 hit each) and drawn; header collapsed; card order fixed by me (§5) | PASS |

**P14 States lines — open verification from the copy review is now CLOSED.** Characters read back live (`51:586`, `51:587`): all six error strings verbatim ("Enter a reason of up to 2,000 characters." / "Check your reason and try again." / "Too many reports. Try again later." / "This request could not be verified. Refresh the page before trying again." / "This listing can no longer be reported here." / "We could not confirm this report. Please avoid submitting it again."), "Sending report…" verbatim, success "Report submitted. Reference: {reference}" verbatim, "No photo available" verbatim. Closed state (`71:663`, button only) sits above open state (`51:577`: label + textarea + Submit + Cancel `56:576`, main component `9:62`) in the VERTICAL Listing details column; disclosure line (`56:578`) verbatim; gallery shows "No photo available" in place; caption "Listing photos — up to 4, from the seller". P14 frame is now 1440×2145. Screenshot of the open state: clean, no clipping. P14 PASSES.

## 4. The 10 NOT VERIFIED screens — resolution confirmed (with 2 exceptions)

| Screen | Outcome |
|---|---|
| P37 | Fixed + verified: labels "New Password" / "Confirm New Password", submit "Reset Password" |
| P39 | **Partially verified (unchanged).** Hero is code (wrapper). Body paragraphs still UNVERIFIED — source `InformationVisibility` is `@chemisttasker/shared-ui`, not in the repo at `f74eaa08`, and the package is **not on the public npm registry** (registry.npmjs.org returns 404 for `@chemisttasker/shared-ui`). No Figma changes to the body. Partial status correctly recorded, not silently fixed. |
| P40 | **Partially verified (unchanged).** Hero is code (wrapper). Body (`AccountDeletionInformation`, same package) still UNVERIFIED, same reason as P39. |
| P41 | Verified — PASS. No changes. |
| P42 | Fixed, but no-access state missing — see §2. |
| P43 | Fixed + verified ("Accept invitation" present). **Frame mislabel found and fixed by me:** node `43:757` was named "P44 — Share QR (/share/qr)" although it is the P43 accept-invite screen (the page had two frames named P44 and no P43). Renamed to "P43 — Accept invite (/content/invite/:token)" (§5). |
| P44 | Fixed + verified: subtitle, invalid line, disclaimer, "Copy link", route label `/share/qr` |
| P46 | Fixed + verified: H1 "Reference questionnaire", sub (questionnaire intro), button "Send reference", header collapsed to logo + "Need help?" (screenshot). **Field labels still UNVERIFIED** (`refereeFields`, shared-core, not in repo); SPEC NOTE present in the card — correctly recorded, not treated as verified. |
| P48 | Verified — PASS (one invented line deleted) |
| P49 | Fixed + verified: sub + "Back to home" / "Find shifts" on the correct screen (`43:1105`). **Header/footer discrepancy stands open** (see §7). |

## 5. Fixes I applied (senior reviewer, small + clear only) — all verified

| # | Fix | Verification |
|---|---|---|
| 1 | **P47 card order:** "Confirm decline" sat above the "Confirm your decision" heading (pre-existing layout the fixer flagged). Moved the heading above the button. Note: `insertChild(4, btn)` (move down one) was a **no-op** in this Figma API version; moving the heading up with `insertChild(3, head)` worked — future builders: move the later node up, never down by one. | Read-back order now [H1, sub, annotation, "Confirm your decision", "Confirm decline", "Keep reviewing", "Refresh request status", "Open questionnaire instead", states]; post-fix screenshot clean. |
| 2 | **P01 "Team" chip wrapped** ("Tea"/"m"): text node was 40×38 (2 lines) in a 72×38 chip. Set auto-size + centred. | Read-back 42×19; post-fix screenshot: "Roster / Team / Shift cover" all on one line. |
| 3 | **P31 "Keep me signed in" wrapped** (96×42, 2 lines): widened to 140px (now 140×21, one line). Note: setting `y` manually did not stick (auto-layout parent overrides it); the layout's own position is correct — label aligns with the checkbox. | Post-fix screenshot: single line, aligned with checkbox, "Forgot Password?" on the right. |
| 4 | **P43 frame rename** (see §4): `43:757` "P44 — Share QR (/share/qr)" → "P43 — Accept invite (/content/invite/:token)". | Read-back: page now has exactly one P43 and one P44 frame. |
| 5 | **Contrast — 6 secondary-on-violet-bg captions (4.04:1, AA fail):** "Photo: pharmacy professional…" (P01), "Find your people. Find your fit." (P02, P03), "Give useful items another working life." (P08), "People. Pharmacy. Possibility." (P25, P27) — all sat on the violet-bg tint panels (`#E3DEF4`). Rebound to `color/text/muted` (5.00:1 on violet-bg, AA pass). Effective backgrounds were confirmed by walking up each text node's ancestors, not assumed. | Read-back: 6/6 rebound. (The underlying tint-panel/photo gap, F-05, remains — real photos still needed.) |
| 6 | **P05 white cover texts bound:** the 3 literal-white texts on the dark cover (eyebrow, org name, subtitle) are now bound to `color/text/on-brand` (`VariableID:3:14`) — the same variable the P01 header button label uses. The "Join ChemistTalker" text's `VariableID:2:7` binding resolves to `brand/navy` (a real local variable, not dangling) — left as-is. | Read-back: 3 rebound; 2:7 resolves. |
| 7 | **Hygiene rebind:** remaining literal `#FFFFFF` fills rebound by the fixer's method (skip instances; roots → `color/bg/page`, others → `color/bg/surface`). 14 fills rebound. **Zero literal white fills remain** (17 found in my first sweep = 3 P05 texts via fix 6 + 14 frames here). `#D9D9D9`: 0 remain. Literal black text fills: 0 (no black-on-black). | Recount after fixes: white 0, grey 0, black-lit-text 0. Header spacers: 47 resized by the fixer; the one remaining 100-tall spacer (`24:145`, P31) is **benign** — it is a 140×100 spacer inside the 398×100 remember-row, fits its parent exactly, no overflow. Not a defect. |

## 6. Library decisions — RULED (design F-02 / F-03)

Counts re-verified live, style-insensitive (family + size, any style string): **Inter SemiBold 12.5px = 29 texts; Outfit SemiBold 36px = 33 texts; Outfit SemiBold 22px = 6 texts.** (The design review's "35 screens ×1 + P06 ×3" was slightly high — actual is 33; P04 has no 36px H1 because its metadata H1 was deleted, which is correct there, and P06's hero is missing — see §1.)

- **F-02 — RULED: record as an approved file step, NO rebind.** "Eyebrow/label — Inter SemiBold 12.5px." Reasons: systematic single-size/single-role usage (eyebrows only, 17 screens), consistent everywhere, not drift; passes contrast at every usage (violet 10.49:1 on white, cyan 7.46:1 on navy, white 16.12:1 on navy); the 0.5px gap to `label-sm` 13px is invisible in practice; rebinding 29 texts would churn the file for no user-facing benefit and risks wraps in fixed-width chips. The brand guide should gain a 12.5px eyebrow step.
- **F-03 — RULED: record as approved file steps, NO rebind.** "Page H1 — Outfit SemiBold 36px; secondary heading — Outfit SemiBold 22px." Reasons: 36px is the file-wide hero-title size, a deliberate consistent choice (recorded as such in `state-wave3.json`), sitting correctly between `headline-lg` 32 and `display-lg` 44; moving 33 H1s to 32 would shrink every hero and change the approved look, moving to 44 would be too large; 22px is likewise a consistent secondary-heading size on 5 board/profile screens. The brand guide should gain these steps.
- **O-01 (Outfit 600 vs guide 700) — recorded, no action.** Figma follows the shipped code (Outfit 600). If the guide's 700 is the intent, that is a joint code + Figma decision for Eslam, not a per-screen fix.
- **P01 header buttons 32px vs theme min-height 44 — recorded, no action.** Desktop pointer UI; 32px header buttons are conventional and pass WCAG 2.2 AA 24px minimum. (The 44px minimum applies to the mobile file.)

## 7. Open items — confirmed correctly recorded (not silently fixed or dropped)

- **P39/P40 body** — unverified, partial status stands (§4).
- **P46 field labels** — unverified, SPEC NOTE in card (§4).
- **P49 header/footer discrepancy** — confirmed live: code (`not-found.tsx`) has no header/footer chrome (plain main); Figma draws full header + footer (frame `43:1105` children: `PublicHeader`, divider, Section, `PublicFooter`). **Ruling: leave as-is, record as open for the coordinator/Eslam.** Removing the chrome is a structural change to the mirror's consistent header/footer convention; it needs a ruling, not a unilateral strip. Not silently fixed, not dropped.
- **P47 card annotation** ("Header on referee routes collapses to 'Need help?' only." inside the card) — file-convention annotation, same pattern as P01's "Illustrative workflow preview…" line. Leave.
- **P07 paragraph ("does not invent a per-store enterprise price"), P06 "Centralized"/"organization", P11 subtitle, P13 "Submit for review"** — all verbatim code (fixer's corrections confirmed by my reads). These are **Eslam code-copy decisions, not Figma defects** — correctly left as-is. Do not re-raise.
- **P03 sample names + no search/filter** — awaiting live data / Eslam's decision; record only.
- **P32 role descriptions** (SignupRolePicker, shared-ui), **P30 "Source: RCH"** (judgment call, source file not located), **P09 step-6 delivery-row chip labels** (not verified live), **P01 other 8 personas** (only Owner detail drawn) — all still open as the fixer recorded them.
- **P10 (Grill Me restriction ladder) and the 5 v2-trace contradictions** — unchanged, record only. Nothing in this batch touches them.

## 8. Contrast gates, fonts, AI-check

- **Contrast (computed from resolved token colours, plus live effective-background checks):** P05 subtitle is white on the dark gradient — passes (white on navy 16.12:1, on violet 10.49:1). P02 chips: dark text on white — pass. P14 states: dark text on subtle/surface — pass. The one real failure found — 6 secondary-on-violet-bg captions at 4.04:1 — is fixed (§5.5). No violet/400 text anywhere. No cyan-on-white text: the one cyan text found (P01 "YOUR NEXT CHAPTER STARTS HERE", Inter 12.5) sits on navy ("Final CTA" fill `#021F4C`, bound) = 7.46:1, pass. Primary/secondary/muted on white and subtle all pass (18.18/5.30/6.55 : 1). White on magenta 4.85:1 pass.
- **Fonts actually rendering:** Inter + Outfit render (not fallback) on all 13 screenshots viewed — Outfit's distinctive geometric forms visible on H1s (P47, P42, P01), Inter on body/labels/buttons. No other family anywhere (2,293 text nodes, Inter/Outfit only, re-confirmed by the recount walk).
- **No AI-looking output:** no AI-writing tells in any drawn copy I read. The only placeholder-ish visible text is the known tint-panel captions (F-05 — real photos still needed, assets pass) and P03's sample names (carried flag). Nothing new slipped in.

## 9. Structure spot-checks (from the task)

- P46/P47 collapsed headers: logo + "Need help?" only, verified by read-back and P46 screenshot.
- P14 closed/open split: verified (§3).
- P05 dark gradient hero + CTAs: verified by read-back (gradient stops navy `#021F4C` → violet `#421CAD` → magenta `#CD06BA`) and screenshot (both CTAs in one row, white text readable).
- P06 cards equalised to 574/574/574, CTAs bottom-aligned per code grid stretch.
- Route labels P44–P47: all corrected (`/share/qr`, `/membership/apply/:token`, `/referee/questionnaire/:token`, `/onboarding/referee-reject/:token`); P43's frame name also corrected (§5.4).
- P10 coverage gap (B1h): closed (§3).
- P31 spacer: benign (§5.7).

## 10. Screenshot log (viewed by me)

| Set | Screens viewed | Result |
|---|---|---|
| A (fixer's 5, re-verified) | P14 open report state, P47 card (pre-fix), P46 collapsed header, P05 dark cover, P02 chips row | All render clean, no clipping/overlap. P47 card showed the order defect (§5.1). |
| B (read-back-only screens) | P01 persona detail, P16, P18, P31 (pre-fix), P42 | All render clean. P01 showed the Team chip wrap (§5.2); P31 showed the keep-me wrap (§5.3). |
| C (post-fix) | P01 persona detail, P31 screen, P47 card | All three fixes confirmed visually (§5). |
| **Total** | **13 screenshots viewed** | Fonts render (Inter/Outfit); no fallback; no clipping or overlap on any viewed screen. |

Screenshots decoded to `/tmp/verify-shots/` (`p14-open`, `p47-card`, `p46-header`, `p05-cover`, `p02-chips`, `p01-persona`, `p16-screen`, `p18-screen`, `p31-screen`, `p42-screen`, `p01-persona-fixed`, `p31-screen-fixed`, `p47-card-fixed`).

## 11. Live verification — NOT done (partial / pending)

- `browser.open` to App 3 (`https://grassy-gray-flamingo-32.hostingersite.com`) **failed with a network error (DNS/timeout/connection refused), no HTTP status**. Per the developer instruction I did not repeat the call and did not route around it. I therefore **cannot confirm the site responds** from this subagent, and no live-vs-Figma verification was performed by me.
- The known limit stands as recorded in NOTES §6 (not re-verified by me): staging CORS only allows `staging.chemisttasker.com.au` and `localhost:3000/5173`, so the Hostinger origin is blocked and data-backed screens show empty/error states ("Could not load shifts — Failed to fetch"), NOT real staging data. Do not treat an empty board as a Figma mismatch.
- **Live-vs-Figma verification is pending the browser task** for the data-backed screens. Nothing in this report claims live verification I did not do.

## 12. Figma quota log

The Education-plan MCP limit (200 calls/day, shared) was hit 3 times during this review: once on `get_variable_defs` (abandoned — not needed; contrast was checked by resolved colour instead), once on verify-3, once on verify-4. Each time I paused 30 minutes and retried once, per the task instruction; both retries succeeded. No hammering. Total Figma MCP calls used by this review: 7 `use_figma` runs (3 verification, 1 fix, 1 verify/fix, 2 screenshot batches) + 1 failed `get_variable_defs`.

## 13. What the fixer must do (bounded — then a short re-review of P06/P07/P42 only)

1. **P06 — add the PublicHero.** New hero frame above the Section head with eyebrow "PEOPLE. PHARMACY. POSSIBILITY." + H1 "A little clarity. A better plan." + sub "Explore the pricing options for your pharmacy and choose the right fit." (verbatim from the wrapper + `public/hero.tsx`; no buttons). Shift Section head / cards / cancellation / footer down; grow the frame. **Verify the parent is `22:205` before editing.**
2. **P07 — repair the hero.** Remove the 3 P06 texts from Hero frame `32:288`; re-establish P07's own hero H1/sub from `OrganizationPricingPage.tsx` (script A deleted them — re-read the code, do not invent); restore both hero buttons ("Ask about organisation pricing" / "Compare standard plans", frame `32:367` was deleted — rebuild as `Button/Primary` + `Button/Secondary` or per the original); restore frame height and sibling positions.
3. **P42 — draw the no-access state** from `app/content/workspace.tsx` (H1 "Your publishing workspace", access copy, "Request access" / "Sign in").
4. Nothing else from this review needs the fixer. Do not touch P06/P07/P42's neighbours; do not re-run the B3c script; double-check every node ID's parent screen before editing (the B3c error was a wrong-screen node ID).

## 14. Limitations (stated plainly)

- No live verification (see §11).
- P39/P40 body paragraphs and P46 field labels remain unverified (sources not in the repo or on public npm) — partial status, not passes.
- P07's correct hero H1/sub strings were not re-read from code in this review (the fixer must read `OrganizationPricingPage.tsx` during repair).
- P09 step-6 delivery-row chip labels were not verified live (fixer's legend line is verbatim; chips unchecked).
- Screenshots cover 10 distinct screens (13 views); the remaining ~39 screens were verified by live read-back only, as the fixer had done.

---

## Re-review (3 screens) — P06, P07, P42 (fixer follow-up to §13)

- **Date:** 2026-12-02 (AEST, evening).
- **File:** Public `vEWO5rnUbT3nrjBQsH99TY`, page "01 — Public screens" (`16:2`).
- **Code head:** `f74eaa08db4fa1a8429b98ff9f7ce35780bd9214` (PR #283, branch `phase3/acceptance-20261202`).
- **Reviewer:** senior frontend reviewer (re-review, read-only in the repo; no code changes; no edits to `state-wave3.json` / `locked-head.json`; nothing else touched; no fixes applied by me — see verdict).
- **Inputs read first:** this report §13, `fix-public.md` "Fixer follow-up (3 screens)" section, `fix3-code-truth.md`, and the fixer's 6 screenshots in `fix3-shots/` (viewed).
- **Method:** independent live re-verification in Figma — my own read-back script (`full-pass/sr-rereview-verify1.js`, run twice: the first run's output was truncated by my own `tail`, so I re-ran once with full capture to a file; same script, same results) + fresh screenshots I took myself (`full-pass/sr-rereview-shot1.js`, 6 shots; the P42 close-up was lost from that batch's output, re-taken in `sr-rereview-shot2.js`), all 6 viewed — plus my own GitHub reviewed reads at the full SHA `f74eaa08` for every verbatim string on the 3 screens (see §15.4). No live-site verification (same limit as §11).

### 15.1 Per-screen verification

#### P06 — Pricing (`22:205`): PASS (§13.1 fully repaired)

- **Hero present.** Frame `Hero` `96:653`, 1440×239, AUTO height (239 = 175 content + 64 pad), inserted at index 2 — children order now `[PublicHeader, header-divider, Hero, Section head, Pricing cards, Cancellation panel, PublicFooter]`. Fill bound `color/bg/surface` (`VariableID:3:3`).
- **Copy verbatim (read back by me, then spot-checked against code myself):** eyebrow "PEOPLE. PHARMACY. POSSIBILITY." (Inter Semi Bold 12.5, `brand/violet` `2:8`, AUTO line-height); H1 "A little clarity. A better plan." (Outfit SemiBold 36, `color/text/primary` `3:10`, h45, AUTO line-height); sub "Explore the pricing options for your pharmacy and choose the right fit." (Inter Regular 16, `color/text/secondary` `3:11`). **No buttons** in the hero (read-back `hasButtons: []`) — correct per `public/hero.tsx` (board undefined). All fills bound by variable name; no literals.
- **Clipping fixed.** Screen `22:205` is FIXED/clips but now 1732 tall with content bottom exactly 1732 (footer @1428+304). Was 1286 vs 1493 content. Hero sits above the (unchanged, correct) Vite section head.
- **Screenshots viewed (fresh, mine):** hero close-up (eyebrow/H1/sub, white bg, no clipping, no buttons) and full screen (hero → section head → cards → cancellation panel → footer, no overlap). Inter/Outfit rendering, not fallback.

#### P07 — Organisation pricing (`32:274`): PASS on §13.2 (§13 repair fully verified; one further addition ruled in §15.2a)

- **Zero P06 copy remains.** My own substring search across the whole P07 frame for "A little clarity" / "Explore the pricing options" / exact "PEOPLE. PHARMACY. POSSIBILITY." returns **[]**. (The footer slogan "People. Pharmacy. Possibility." is sentence-case and is not P06 hero copy — it is the file-wide footer line, present on all screens.)
- **Own hero copy, verbatim (read back + spot-checked against `OrganizationPricingPage.tsx` by me):** H2 `32:297` "A larger pharmacy network needs a clearer operating model." (Outfit SemiBold 36, `color/text/on-brand` `3:14`, h45, AUTO line-height — the stale PIXELS 32 is fixed); sub `32:298` "If your organisation manages multiple pharmacies, multiple admins or a larger staffing rollout, tell us how you operate. We will tailor the commercial setup around the product capabilities already available to your organisation." (Inter Regular 16, `3:14`, 1000 wide, 2 lines, PIXELS 23 line-height = 16 × 1.44 — consistent with the code's 1.75 at md 17px scaled to the file's 16px; not a defect). Chip "Organisation plans" (142×28, Inter Semi Bold 13, text bound `3:14`) as first child. Hero children order `[chip, H2, sub, hero buttons]` — matches code order.
- **Buttons are library instances:** `Button/Primary` Medium `9:28`, 246×40, "Ask about organisation pricing"; `Button/Secondary` Medium `9:62`, 202×40, "Compare standard plans". Labels set on the instance text children; sizes match the spec exactly.
- **Heights fixed.** Hero `32:288` FIXED 248 → **347** (content 283 + 64 pad); screen `32:274` FIXED 1905 → **2356** with content bottom exactly 2356 (footer @2052+304). H2 32 → 45.
- **"What determines the plan" section restored.** Frame `32:296` (now 233 tall, was 343) starts with its own heading "What determines the plan?" + verbatim paragraph ("Organisation pricing is intentionally enquiry-based. The current page does not invent a per-store enterprise price: structure, pharmacy count, admin access, rollout needs and support requirements all affect the setup.") + determinant chips. The H2/sub no longer sit inside it.
- **Screenshots viewed (fresh, mine):** hero close-up (chip legible, white H1 on one line, 2-line sub, both buttons in one row, navy bg, no clipping/overlap) and full screen (hero → determinants → enquiry form → footer, no overlap). Hero keeps the file's solid-navy fill (`brand/navy` `2:7`) rather than the code's gradient — pre-existing file treatment, not in the bounded §13 spec; recorded as a non-blocking observation (§15.5), not a defect.

#### P42 — Publishing workspace (`43:689`): PASS on §13.3 (no-access state fully verified; one further addition ruled in §15.2b)

- **No-access state drawn.** Frame `No-access state` `96:664`, 1440×349, AUTO (349 = 300 content + 48 pad + 1 rounding), inserted before `PublicFooter` — children order `[PublicHeader, header-divider, Hero, Tabs, Workspace body, Empty state, No-access state, PublicFooter]`. Fill bound `color/bg/surface` (`3:3`), 1px border bound `color/border/default` (`3:15`).
- **Copy verbatim (read back + spot-checked against `app/content/workspace.tsx` by me):** annotation "State — no access: shown when the account has no publishing responsibilities." (builder annotation, not code copy); eyebrow "ChemistTasker publishing" (Inter Semi Bold 12.5, `brand/violet` `2:8`); H1 "Your publishing workspace" (Outfit SemiBold 36, `3:10`); copy "Publishing requires an invitation and assigned responsibilities. Accept the invitation sent to your email or ask for your access to be reviewed." (Inter Regular 16, `3:11`, 1000 wide, 2 lines); buttons `Button/Primary` Medium `9:28`, 160×40, "Request access" + `Button/Secondary` Medium `9:62`, 160×40, "Sign in"; note "Requesting access does not grant publishing responsibilities." (Inter Regular 14, `3:11`). All fills bound by variable name.
- **Frame self-grew.** Screen `43:689` is AUTO: 1064 → **1413**, content bottom exactly 1413. No manual resize needed.
- **Screenshots viewed (fresh, mine):** state close-up (annotation, eyebrow, H1, copy, both buttons, note — no clipping) and full screen (main workspace above, no-access block between empty state and footer, no overlap).

### 15.2 Rulings (decided, not just recorded)

#### (a) P07 wrapper PublicHero — NEEDED: fixer item

- **Code (read by me at `f74eaa08`):** `frontend_web/landing_next/app/(public)/pricing/organization/page.tsx` renders `<PublicHero title="Your organisation. Connected." description="Bring your pharmacies, people and everyday operations together."/><PublicEntry page="OrganizationPricingPage"/>` — exactly parallel to P06's `pricing/page.tsx`, which renders the same wrapper + `PricingPage`. `public/hero.tsx` renders eyebrow + H1 + intro, no buttons (board undefined on these routes).
- **Ruling: Figma needs the wrapper PublicHero too.** The mirror convention is that the wrapper governs (this report §1: same convention as P39/P40/P41; P06's wrapper hero was added on that basis in §13.1). The Vite dark hero card is the page's own hero, rendered *below* the wrapper hero in code — Figma currently shows only the card, so the top of the route is missing. The "two heroes stacked" look is the code's own design, not a Figma invention; the wrapper band is light/surface while the card is dark navy, so they read as distinct bands, as on P06 (light hero above the Vite section head). The Vite card alone is **not** sufficient.
- **Fixer item (exact strings):** add a PublicHero frame to P07, same construction as P06's hero `96:653` (1440 wide, VERTICAL, pad 64/48, gap 16, fill `color/bg/surface` `VariableID:3:3`, `layoutSizingHorizontal` FILL), inserted at index 2 of `32:274` (after `header-divider`, above Hero `32:288`): eyebrow "PEOPLE. PHARMACY. POSSIBILITY." (Inter Semi Bold 12.5, `brand/violet` `2:8`, letter-spacing 1.8px); H1 "Your organisation. Connected." (Outfit SemiBold 36, `color/text/primary` `3:10`); sub "Bring your pharmacies, people and everyday operations together." (Inter Regular 16, `color/text/secondary` `3:11`); no buttons. Screen `32:274` is FIXED/clips: resize 2356 → 2595 (expected: +239 hero height — verify the actual built hero height and resize to the true content bottom, as was done for P06). Verify the parent is `32:274` before editing.

#### (b) P42 main-state hero missing eyebrow + "Visit the community" button — IN SCOPE for this follow-up: fixer item (not a separate open item)

- **Code (read by me at `f74eaa08`):** `app/content/workspace.tsx` main state renders `<header class="ct-heading"><div><p class="ct-eyebrow">ChemistTasker publishing</p><h1>A place for your perspective.</h1><p>Write, review, and share with the pharmacy community.</p></div><Link class="ct-button" href="/hubs"><Eye size={18}/>Visit the community</Link></header>`. My read-back confirms Figma's main hero `43:703` has only the H1 `43:704` + sub `43:705` — no eyebrow, no button instance (`instances: []`).
- **Ruling: in scope for this follow-up.** Same screen, same hero pattern as the no-access state just verified, small mechanical fix with exact strings — not a new workstream. The senior review passed the main state in the §13 round, but that pass predates the no-access state being drawn; leaving the two states inconsistent on the same screen (no-access has the eyebrow, main does not) would be the wrong outcome.
- **Fixer item (exact spec):** in hero `43:703` (AUTO height — it self-grows; screen `43:689` is AUTO too, so no manual resize should be needed, but verify the content bottom after): add eyebrow text "ChemistTasker publishing" (Inter Semi Bold 12.5, `brand/violet` `2:8`, letter-spacing 1.8px — same treatment as the no-access eyebrow `96:666`) as the first child; add a `Button/Secondary` Medium instance (`9:62`) labelled "Visit the community" below the sub. **Variant reason (verified in code, not guessed):** the link's class is plain `ct-button`, not `ct-primary`; `app/content/content.css` at `f74eaa08` defines `.ct-button` as white bg / 1px `#ACB7C9` border / navy text (the outlined style) and `.ct-button.ct-primary` as the violet fill — so the Figma mapping is Secondary. The code places the link to the right of the heading block (flex `space-between` header); in the Figma vertical hero the faithful placement is below the sub, stacked like the other single-button heroes.

### 15.3 Chip-fill ruling — ACCEPTED EXCEPTION (no fix)

- **P07 chip fill is literal white at 0.15 opacity** (`SOLID #FFFFFF op0.15`, no variable) — confirmed by my read-back. The chip text is bound (`color/text/on-brand` `3:14`).
- **Ruling: acceptable exception, same class as P05's literal gradient stops** (this report §5.6/§8). Reasons: the fill is a translucency treatment, not a token colour — no variable in the file expresses "white at 15%"; the fixer verified that binding + 0.15 opacity did not survive together, so this is a tooling limit, not drift; the chip renders legibly (white 13px SemiBold on navy lightened ~15% — contrast still far above AA, screenshot viewed); the code itself specifies `rgba(255,255,255,.15)`, which is exactly what is drawn. Record as an accepted exception. No fix required.

### 15.4 Code spot-checks (by me, GitHub reviewed reads at full SHA `f74eaa08`)

| File | What I confirmed |
|---|---|
| `frontend_web/landing_next/app/(public)/pricing/page.tsx` | `<PublicHero title="A little clarity. A better plan." description="Explore the pricing options for your pharmacy and choose the right fit."/>` + `<PublicEntry page="PricingPage"/>` |
| `frontend_web/landing_next/public/hero.tsx` | Renders eyebrow `PEOPLE. PHARMACY. POSSIBILITY.` + H1 + `public-intro`; no buttons when `board` is undefined (board adds benefits + art — not used on these routes) |
| `frontend_web/landing_next/app/(public)/pricing/organization/page.tsx` | `<PublicHero title="Your organisation. Connected." description="Bring your pharmacies, people and everyday operations together."/>` + `<PublicEntry page="OrganizationPricingPage"/>` |
| `frontend_web/landing_next/migrated/pages/OrganizationPricingPage.tsx` | Hero card: chip "Organisation plans" (`rgba(255,255,255,.15)`, `#fff`); H2 "A larger pharmacy network needs a clearer operating model."; sub verbatim (1 hit); buttons "Ask about organisation pricing" (contained, scrolls to `#organisation-enquiry`, 2 hits incl. form heading) / "Compare standard plans" (outlined, → `/pricing`); gradient `#061B54 → #5222B8 → #B30FA4` |
| `frontend_web/landing_next/app/content/workspace.tsx` | No-access state verbatim (eyebrow, H1, copy, "Request access" `ct-primary` authenticated branch + note, "Sign in" signed-out branch); main state eyebrow + H1 + sub + `<Link class="ct-button" href="/hubs">Visit the community</Link>`; loading line "Opening your publishing workspace…" (transient, correctly not drawn) |
| `frontend_web/landing_next/app/content/content.css` | `.ct-button` = white bg / `#ACB7C9` border / navy text; `.ct-button.ct-primary` = `#5222B8` fill — grounds the Secondary mapping in §15.2b |
| `frontend_web/landing_next/app/globals.css` | `.eyebrow` rule `color:var(--purple)`, letter-spacing 1.8px — grounds the P06/P07 eyebrow treatment |

### 15.5 Contrast gates, fonts, AI-check (3 screens only)

- **Contrast (resolved token colours):** P06 eyebrow violet `#421CAD` on white 10.49:1; H1 primary `#06123A` on white 18.18:1; sub secondary `#5E6B8D` on white 5.30:1. P07 white texts on navy `#021F4C` 16.12:1; chip text white on navy-plus-15%-white still far above AA. P42 no-access: same tokens as P06; note 14px secondary 5.30:1; annotation muted `#525D7A` on white 6.55:1. Buttons are the gated library instances (`9:28` / `9:62`) already verified in the main review. **All pass; no new failures.**
- **Fonts actually rendering:** Inter + Outfit render (not fallback) on all 6 fresh screenshots — Outfit's geometric forms visible on H1s, Inter on body/labels/buttons.
- **No AI-looking output:** all drawn copy on the 3 screens is verbatim code strings (verified above) or the file's established builder annotations ("State — no access: …"). Nothing invented.
- **Non-blocking observation (not a fixer item):** P07's hero keeps the file's solid-navy fill while the code specifies a navy→violet→magenta gradient with a cyan radial glow. This is the pre-existing file treatment for this hero (it predates the fix), §13 did not specify a fill change, and the P05 cover precedent shows the file does use gradients where specified — so this is a coordinator call about whether P07's hero should match the code gradient, not a defect in the §13 repair. Left as an observation.

### 15.6 Screenshot log (fresh, viewed by me)

| Shot | Result |
|---|---|
| P06 hero close-up `96:653` | Clean: eyebrow/H1/sub, white bg, no buttons, no clipping |
| P06 full `22:205` | Clean: hero → section head → cards → cancellation → footer, no overlap |
| P07 hero close-up `32:288` | Clean: chip, white H1 one line, 2-line sub, both buttons one row, navy bg |
| P07 full `32:274` | Clean: hero → determinants → enquiry form → footer, no overlap |
| P42 no-access close-up `96:664` | Clean: annotation, eyebrow, H1, copy, both buttons, note |
| P42 full `43:689` | Clean: main workspace → no-access block → footer, no overlap |

Fresh screenshots saved to `full-pass/sr-rereview-shots/` (`p06-full`, `p06-hero`, `p07-full`, `p07-hero`, `p42-full`, `p42-state`). **All 6 are byte-identical (same SHA-256) to the fixer's `fix3-shots/` files** — nothing in the file changed between the fixer's verification and mine, and the renders are deterministic. Scripts: `full-pass/sr-rereview-verify1.js`, `sr-rereview-shot1.js`, `sr-rereview-shot2.js`.

### 15.7 Figma quota log

4 `use_figma` runs this re-review (verify ×2 — second run was a re-run of the same script for full output capture, not a retry after a limit; shots ×2 — the P42 close-up was re-taken after it was lost from batch 1's output). **The 200/day limit was not hit at any point; no pause was needed.** No hammering. GitHub reads (separate quota) do not count against the Figma limit.

## BATCH VERDICT (re-review): CONDITIONAL PASS

- **§13 repairs — all three PASS, verified independently by read-back + fresh screenshots + my own code reads:** P06 hero added verbatim with correct bindings and no clipping; P07 hero rebuilt with its own copy, both buttons as library instances, line-height and heights fixed, zero P06 copy remaining; P42 no-access state drawn verbatim with both buttons.
- **What remains — two small, specified fixer items on the same 3 screens (§15.2):** (a) P07 wrapper PublicHero ("Your organisation. Connected." / "Bring your pharmacies, people and everyday operations together.", no buttons) — add above the Vite hero card, resize the FIXED screen 2356 → ~2595; (b) P42 main-state hero eyebrow ("ChemistTasker publishing") + `Button/Secondary` "Visit the community" below the sub. Neither is an error in what is drawn — both are code elements not yet drawn.
- **Chip fill (§15.3):** accepted exception, no fix.
- **Close-out:** after the fixer applies (a) and (b), confirm by read-back + screenshots of the two additions only. No further senior round is needed unless that check finds something new. Do not touch any other screen; do not rebind F-02/F-03; do not touch P39/P40/P49; do not edit `state-wave3.json` / `locked-head.json`; no contradictions/P10 change.

---

## Re-verification sweep — 2026-12-02 (evening), branch tip 8f25af2c (full report: `full-pass/reverify-sweep.md`)

- **P14 — PASS** (read-back + screenshots `reverify-shots/P14.png`, `P14-report.png`): "Cancel report" `56:576` (instance `9:62`, 632×40) + disclosure line `56:578` present and verbatim; section order correct; no clipping.
- **P07 wrapper PublicHero (§15.2a) — CLOSED / PASS** (read-back + `reverify-shots/P07.png`, `P07-hero.png`): PublicHero `103:657` at index 2, 1440×239, "Your organisation. Connected." / "Bring your pharmacies, people and everyday operations together." verbatim, no buttons; screen 2356→2595.
- **P42 main-state hero (§15.2b) — CLOSED / PASS** (read-back + `reverify-shots/P42.png`): eyebrow "ChemistTasker publishing" + "Visit the community" button present; no-access state intact.
- **P37 — FAIL (bounded)**: "Failed to reset password. The link may be invalid or expired." is NOT drawn anywhere on the screen (live full-text search: 0 hits for "fail"); only "Passwords do not match" is shown. Fixer to draw the second error state.
- **P39 — PASS\*** (screenshot clean; body paragraphs still UNVERIFIED — standing partial status, unchanged).
- **P40 — PASS\*** (screenshot clean; body still UNVERIFIED — standing partial status, unchanged).
- **P41 — PASS** (read-back + `reverify-shots/P41.png`; the 1 overflow flag was a false positive).
- **P43 — FAIL**: screen 785 tall vs content bottom 904 (119px short, `clipsContent: true`); footer bottom clipped (copyright row not visible); "Done" state line half-cut at the section/footer boundary; Loading/Unavailable annotation `69:649` hidden behind the footer. Fixer to grow/re-flow the screen to 904 and re-verify.
- **P44 — PASS** (read-back + screenshot).
- **P46 — PASS** (read-back + screenshot; field labels still UNVERIFIED — standing status).
- **P48 — PASS** (invented line confirmed absent; read-back + screenshot).
- **P49 — PASS** (read-back + screenshot; header/footer discrepancy stands as recorded).

---

## Fix re-verification — 2026-12-02 (evening), 3 FAILs (full report: `full-pass/fix-reverify-fails.md`)

- **P37 — FIXED / PASS** (read-back + viewed `fix-reverify-shots/P37.png`): "Failed to reset password. The link may be invalid or expired." now drawn verbatim as new node `113:658` (clone of the "Passwords do not match" annotation `41:712`, same style), directly after it in auth-card `41:697`; code citation `ResetPasswordPage.tsx` at `8f25af2c` (catch → `setError`, single `<Alert severity="error">`); card 558→616, section 718→776, screen 1095→1153, slack 0.
- **P43 — FIXED / PASS** (read-back + viewed `fix-reverify-shots/P43.png`): invite-card `43:773` 605→723, wrap `43:772` 486→723, section `43:771` 527→883, footer `43:780` y=600→956, screen 785→1260 (slack 0); "Done" line bottom 623 and Loading/Unavailable annotation `69:649` bottom 836, both above footer top 956; footer bottom = screen bottom; no copy changed.
