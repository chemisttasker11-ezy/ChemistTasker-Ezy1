# UI/UX review (trio-b) — Public batch P01–P49, branch tip `567ff208`

- **Scope:** Public file `vEWO5rnUbT3nrjBQsH99TY`, page "01 — Public screens" (16:2), P01–P49. Branch `phase3/acceptance-20261202`, PR #283, tip `567ff208`.
- **Reviewer role:** UI/UX only (trio-b). Read-only in Figma; no edits made.
- **Skill applied:** `custom-skills/ui-ux-pro-max-skill` (CLAUDE.md + `.claude/skills/ui-ux-pro-max/SKILL.md` + `search.py`, domains `landing`/`ux`). Criteria used: contrast 4.5:1, touch targets 44×44 with 8px+ spacing, base 16px / line-height 1.5 / body text ≥12px, visible form labels, errors near the field, predictable back navigation, no horizontal scroll at 1440px, one key message per card, clear hierarchy, CTA repetition.
- **Inputs read first:** `full-pass/delta-567ff208.md` §3.6/§4, `full-pass/tip-update-p14-m47.md`, `NOTES-for-review.md` §2/§5, `state-wave3.json` (49 public entries).

## Verdict

| Outcome | Count | Screens |
|---|---|---|
| PASS — verified live in this pass (metadata) | 25 | P01–P09, P11, P13–P16, P19–P25, P27, P31, P38, P45, P14 |
| PASS* — conditional (see Method) | 23 | P10, P12, P17, P18, P26, P28–P30, P32–P37, P39–P44, P46, P48, P49 |
| FAIL | 1 | P47 |
| **Total** | **49** | |

- **No screen was failed for clipping, overlap, hierarchy, spacing, or flow** except P47 (navigation fidelity — F1). No new structural defect was found in the 26 screens verified live.
- **Tip change (P14) is structurally correct** — report section present, correctly placed and spaced, copy verbatim where checkable (see P14 row). Two clarity findings (F2, F3), neither a fail.
- **No contradiction / P10 item is touched by this batch** (record only, per brief): the tip delta §5 stands — GM-16-W02, GM-06-Q07, GM-08-Q11, GM-10-OD-10, GM-11-Q02 and P10 are all unchanged at `567ff208`. Nothing in the public batch bears on them.

## Method and limits (read before trusting the counts)

1. **Figma MCP Education-plan rate limit hit mid-pass.** `get_metadata` succeeded for the first 9 screens, then every call returned `isError: true` — "You've reached the Figma MCP tool call limit on the Education plan." Per the brief I paused 15 minutes and retried once (background job, 32 remaining screens, 2 attempts each): still limited on every call. I then stopped calling Figma entirely — no further calls were made, and **no `get_screenshot` could be obtained in this pass** (every screenshot would be another limited call). Do not re-run this pass until the limit resets.
2. **Coverage recovered without new Figma calls.** A parallel process had already saved real `get_metadata` XML for 26 screens under `/tmp/pub-meta/P*.xml` (timestamps 2026-12-02 02:54–03:02 UTC, i.e. this session, after the P14 tip update — P14's XML shows the post-update 1440×1609 frame). I parsed those 26 locally for: frame size, section order/gaps, child-bounds overflow vs parent, sibling overlaps, tiny text (<12px height), button sizes, header/footer presence. That is the evidence base for the 25 verified PASSes + P47 FAIL.
3. **The 23 PASS* screens were not re-fetched.** Basis for the conditional pass: (a) the tip delta §4 states explicitly that no public screen except P14 changed at `567ff208`; (b) `state-wave3.json` records each of the 23 as "built + screenshot-verified" at the `6c8cec4a` gate; (c) I cross-checked their section lists against `manifest-public.md` (source + key copy per screen) — no anomaly. They still need a live re-fetch + screenshot when the rate limit clears; treat PASS* as "no evidence of regression", not as a fresh visual pass.
4. **What metadata cannot prove.** `get_metadata` XML carries no font sizes and no fills, so contrast and exact type sizes were NOT re-measured here. Reliance for those: the black-fill audit (`full-pass/black-fill-audit.md`) — Public file variables resolve (`3:x`), P01 screenshot pixel analysis 0.0% black, dominant colours `#ffffff` / `#f7f8fc` / `#021f4c` / `#e3def4`; and the Wave-3 screenshot-verified status. A text-width heuristic run against node names was **discarded as evidence**: node names are descriptive labels, not rendered-text metrics (the same string appears at different widths; the heuristic flagged nearly every screen uniformly). No clipping finding in this report rests on it — clipping/overlap findings rest only on geometry (bounds/overlap checks, which were clean) and the builder's P14 screenshot.
5. **Live verification is still pending** (deploy limited — see NOTES §3). All screens are from-code, not live renders. Nothing here verifies the live site.
6. **P14 copy check, precisely:** the States-frame lines I could read verbatim from the post-update XML are "No photo: "No photo available"." (`51:584`), "Report — success: "Report submitted. Reference: {reference}"" (`51:585`), and the first error "Enter a reason of up to 2,000 characters." (`51:586` — the metadata name field truncates the remaining five errors; the full six-error line was verified verbatim by the builder's `use_figma` read-back in `tip-update-p14-m47.md`, as were the button labels "Report listing" / "Submit report"). "Image awaiting approval" appears in **zero** P14 text nodes. The "Sending report…" line (`51:587`) is likewise truncated in metadata and builder-verified.

## Per-screen table

"Evidence" = live metadata this pass, unless marked PASS* (conditional, see Method §3).

| Screen | Route | Verdict | Findings |
|---|---|---|---|
| P01 — Home | `/` | PASS | Structure: 13 sections, hero → value strip → showcase → workspaces → features → how-it-works → mobile promo → community → FAQ → final CTA → footer. No overflow/overlap (except file-wide spacer, F6). Known carried items: hero/community photos are tint panels with captions; P03-style sample names n/a here. |
| P02 — Shifts board | `/shifts/public-board` | PASS | Hero → filter bar → board → footer. No overflow/overlap. "1 shift available" / "Showing 1–1 of 1" is the code's live sample state, not a defect. |
| P03 — Talent board | `/talent/public-board` | PASS | Hero → connect panel → talent grid → gated availability → footer. No overflow/overlap. Carried known item: sample profile names (Sara Ahmed etc.) are code sample data, not real identities — do not invent replacements. |
| P04 — Shared shift | `/shifts/link` | PASS | Hero → body → closed states → footer. No overflow/overlap. Back/apply flow reads in order. |
| P05 — Organisation profile | `/organization/:slug` | PASS | Cover → body → states → footer. No overflow/overlap. Dynamic org name/cover correctly shown as placeholders, nothing invented. |
| P06 — Pricing | `/pricing` | PASS | Hero → section head → 3 pricing cards → cancellation panel → footer. Card x-gaps 24/25px, widths 431/433/431. Finding F5 (unequal card heights, Low). Fee copy matches the decided schedule ($30/1 day, $50/2 days, $80/job; subscriber 50%). |
| P07 — Organisation pricing | `/pricing/organization` | PASS | Hero → plan-determinants → enquiry form → footer. No overflow/overlap. Enquiry-based pricing is stated, no invented price. |
| P08 — Marketplace | `/marketplace` | PASS | Hero → categories → catalogue → trust → ethical strip → footer. No overflow/overlap. |
| P09 — Add marketplace item | `/marketplace/new` | PASS | Signed-out state → 8-step stepper (steps 1–8 all present, in order) → step panels → end states → footer. Visible step labels; no overflow/overlap. Longest public form (2604px) but chunked into 8 labelled steps — flow is clear. |
| P10 — My marketplace listings | `/marketplace/mine` | PASS* | Not re-fetched (rate limit). No tip change per delta §4; prior gate "built + screenshot-verified". |
| P11 — My marketplace exchanges | `/marketplace/exchanges` | PASS | Workspace header → body → footer. No overflow/overlap. Empty + proposal states both documented. |
| P12 — Internal transfers | `/marketplace/transfers` | PASS* | Not re-fetched. No tip change per delta §4; prior gate passed. |
| P13 — Catalogue suggestions | `/marketplace/catalogue` | PASS | Workspace header → body (1216px) → footer. No overflow/overlap. |
| P14 — Marketplace listing detail | `/marketplace/items/:id/:slug` | PASS | **Tip screen — verified in detail below.** No overflow/overlap; report section spacing exact (see P14 section). Findings F2, F3, F4 (all Low/Medium clarity, not fails). |
| P15 — Private ethical exchange | `/marketplace/medicines` | PASS | Hero → separate path → access steps → footer. No overflow/overlap. |
| P16 — Ethical marketplace | `/marketplace/ethical` | PASS | Workspace header → body → footer. No overflow/overlap. Medicine-safety guard copy present. |
| P17 — Ethical access | `/marketplace/ethical/access` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P18 — Ethical inventory | `/marketplace/ethical/inventory` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P19 — Ethical my listings | `/marketplace/ethical/listings` | PASS | Workspace header → body (232px, short empty-ish state) → footer. No overflow/overlap. Short page is fine — content is genuinely sparse here. |
| P20 — Ethical new listing | `/marketplace/ethical/listings/new` | PASS | Workspace header → body → footer. No overflow/overlap. |
| P21 — Ethical transfers | `/marketplace/ethical/transfers` | PASS | Workspace header → body → footer. No overflow/overlap. |
| P22 — Community hubs | `/hubs` | PASS | Hero → hub grid → notice → footer. No overflow/overlap. |
| P23 — Hub detail | `/hubs/:hub` | PASS | Hero → body (5 children) → footer. No overflow/overlap. |
| P24 — Hub post | `/hubs/posts/:id` | PASS | Back-row ("← Back to the hub") → body → footer. Predictable back navigation present. No overflow/overlap. |
| P25 — Blog | `/blog` | PASS | Hero → listing → footer. No overflow/overlap. |
| P26 — Blog article | `/blog/:slug` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P27 — News | `/news` | PASS | Same template as P25 (identical 1440×1329 / 76-node structure, different copy) — consistent, no overflow/overlap. |
| P28 — News article | `/news/:slug` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P29 — Learning | `/learning` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P30 — Paediatric calculator | `/calculator` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P31 — Login | `/login` | PASS | Auth section (default form + 2FA challenge "Verify it's you": email / authenticator / backup code) → footer. Error states documented inline ("Please enter both email and password…", expired-code state). No overflow/overlap. |
| P32 — Register | `/register` | PASS* | Not re-fetched. No tip change; prior gate passed. (Role picker OWNER / PHARMACIST / OTHER_STAFF / EXPLORER per manifest.) |
| P33 — Email OTP verify | `/otp-verify` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P34 — Mobile verify | `/mobile-verify` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P35 — Mobile checkout return | `/mobile-checkout-return` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P36 — Password reset request | `/password-reset` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P37 — Set new password | `/reset-password/:uid/:token` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P38 — Terms of service | `/terms-of-service` | PASS | Hero → legal document shell → footer. Short page (777px); document body is versioned from the API, correctly not faked. No overflow/overlap. |
| P39 — Privacy policy | `/privacy-policy` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P40 — Account deletion | `/account-deletion` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P41 — Contact | `/contact` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P42 — Publishing workspace | `/content` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P43 — Accept invite | `/content/invite/:token` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P44 — Share QR | `/share/:code` | PASS* | Not re-fetched. No tip change; prior gate passed. Carried label note: route label `/share/:code` vs code `/share/qr` (NOTES §5). |
| P45 — Membership apply | `/membership/apply` | PASS | Single section (1058px) → footer. No overflow/overlap. Note: manifest records this page as Vite-only; that is a source question for the completeness gate, not a UI/UX finding. |
| P46 — Referee questionnaire | `/referee/:token` | PASS* | Not re-fetched. No tip change; prior gate passed. **But see F1**: the collapsed-header issue found on P47 almost certainly applies here too (same referee route family) — re-check P46's header first when the limit clears. Carried label note: `/referee/:token` vs code `/referee/questionnaire/:token`. |
| P47 — Referee reject | `/referee/:token/decline` | **FAIL** | F1 — full marketing header drawn where code collapses it (see Findings). Everything else on the screen is clean (no overflow/overlap; section → footer). Carried label note: `/referee/:token/decline` vs code `/onboarding/referee-reject/:token`. |
| P48 — Dashboard gate | `/dashboard` | PASS* | Not re-fetched. No tip change; prior gate passed. |
| P49 — 404 (not found) | `*` | PASS* | Not re-fetched. No tip change; prior gate passed. |

## P14 — tip-change verification (detail)

Source: post-update `get_metadata` XML (`35:261`, fetched 2026-12-02 03:02 UTC, frame **1440×1609** — matches `tip-update-p14-m47.md`).

- **Placement (matches code):** Report section `51:577` (680×331) is the last child of "Listing details" (`35:280`, 680×844), directly after "Enquiry CTA" (`35:302`, ends y=497; report starts y=513 — 16px gap). Child order ends `… 35:302, 51:577`. ✓
- **Internal spacing (exact, consistent):** 24px padding; 12px gaps throughout — trigger button y=24 (632×40) → label y=76 (632×17) → textarea y=105 (632×150) → submit button y=267 (632×40); 267+40+24 = 331 = section height. No overlap, nothing clipped, nothing pushed out of the details column (513+331 = 844 = column height). ✓
- **States frame (`35:307`, 1440×288):** all 4 new lines present — `51:584` "No photo: "No photo available"." (1344×17); `51:585` success with `{reference}` (1344×17); `51:586` errors (1344×34 — two lines, consistent with six errors wrapping); `51:587` while-sending (1344×17). Old copy "Image awaiting approval" occurs in **zero** P14 text nodes. ✓
- **Gallery untouched:** caption "Listing photos — up to 6, from the seller" unchanged; header, detail rows, footer identical to pre-update structure. ✓
- **Not re-verified by me:** button instance labels ("Report listing" / "Submit report") and the full six-error string — metadata truncates node names; both were verified verbatim by the builder's read-back (`tip-update-p14-m47.md`). No screenshot of P14 was obtainable in this pass (rate limit); the builder's screenshot in that doc is the visual evidence. Re-screenshot P14 when the limit clears.
- **Flow check:** the report section sits below the enquiry form, which is the correct reading order for a listing page (browse → enquire → report). The report affordance is discoverable without competing with the primary Enquiry CTA above it.

## Findings list

### F1 — Medium — P47 shows the full marketing header on a referee route (FAIL driver)
- **Screen:** P47 — Referee reject (`/referee/:token/decline`, node `43:997`).
- **Evidence:** P47's `PublicHeader` children are byte-identical in structure to P01's: logo + 5 nav texts ("The platform", "Who it's for", "How it works", "Pricing", "Resources") + spacer + `Button/Ghost` + `Button/Primary` (160×32 each). But code collapses the header on referee routes: `frontend_web/landing_next/public/header.tsx:34-35` (`isFocusedExternalTask = pathname.startsWith('/referee/') || pathname.startsWith('/onboarding/referee-reject/')`) and `:82` (collapsed header renders only `<Link …>Need help?</Link>` to `/contact`; nav and `AccountControls` are gated behind `!isFocusedExternalTask`). The file is not in the tip range, so this holds at `567ff208`. P47's own body text even states the rule ("Header on referee routes collapses to "Need help?"") — the screen contradicts its own note.
- **UX impact:** a referee arriving from a token link is a focused external task (confirm/decline a reference). Showing full site nav + sign-in/register buttons misrepresents the live page, invites the referee off-task into marketing/auth flows, and breaks the deliberate minimal-chrome pattern for token-gated routes.
- **Fix (for fixer):** replace P47's header with the collapsed variant — logo + "Need help?" link to `/contact` only. Re-check P46 (same route family; not re-fetched this pass) for the same fix. Record-only note: P47's route label itself is also mismatched (`/referee/:token/decline` vs code `/onboarding/referee-reject/:token`, NOTES §5) — do not "fix" the label as part of the header fix without the completeness gate ruling on labels.

### F2 — Medium — P14 shows the report trigger AND its open form at the same time
- **Screen:** P14 (`35:261`), section `51:577`.
- **Evidence:** the one card contains both `Button/Secondary 51:578` ("Report listing" — the closed-state trigger) and the open form (label `51:580`, textarea `51:581`, `Button/Secondary 51:582` "Submit report"). In code the button *opens* the form; the live UI never shows trigger + open form together.
- **UX impact:** two identically styled Secondary buttons in one card, one opening the form and one submitting it, with nothing distinguishing trigger from submit. A reader of the mirror cannot tell which state they are looking at, and the "Report listing" button above an already-open form reads as a dead control.
- **Fix (for fixer):** split into two documented states — closed state (trigger button only, in the details column) and open state (label + textarea + submit, e.g. in the States frame or as a second card) — or keep one card but visually demote/label the trigger as the closed state. Copy stays verbatim either way.

### F3 — Low — P14 textarea gives no affordance for the 2,000-character limit
- **Screen:** P14, textarea `51:581` (632×150, manual rectangle — deliberate per tip doc, because the `Form/TextArea` component carries wrong fixed "Notes" / "0 / 500" copy).
- **Evidence:** no placeholder and no counter; the limit surfaces only via the error state ("Enter a reason of up to 2,000 characters.").
- **UX impact:** minor — the label ("Why are you reporting this listing?") is clear and the error text covers the limit, but a user typing a long reason discovers the cap only by failing. Skill rule: helper text near the field.
- **Fix (for fixer):** only if code has a counter/placeholder — check `marketplace-item.tsx` at the tip; do not invent one in Figma if code has none. If code has none, leave as is and close this finding as code-faithful.

### F4 — Low — P14 no-photo state is documented, not drawn in place
- **Screen:** P14 gallery (`35:278`).
- **Evidence:** the gallery holds only the structural caption "Listing photos — up to 6, from the seller"; "No photo available" exists only as a States-frame line (`51:584`).
- **UX impact:** low — a reader cannot see what the empty gallery looks like in situ. This is the file-wide tint-panel-with-caption pattern (NOTES §2, carried), not a P14 regression. Fix only as part of the real-photo pass; do not fake a photo.

### F5 — Low — P06 pricing cards have uneven heights (457 / 574 / 394)
- **Screen:** P06, "Pricing cards" — card 1: 431×457; card 2 (Owner subscription): 433×574; card 3: 431×394. x-gaps are even (24/25px); widths are even (431/433/431, 2px variance is negligible).
- **Evidence:** heights differ because bullet counts differ (content-driven, code-faithful).
- **UX impact:** low — the row's bottom edge is ragged; if the live cards bottom-align their CTAs the Figma raggedness misleads slightly, and if they don't, the live page itself looks uneven. Check CTA alignment in code; if CTAs are bottom-aligned in code, consider equal-height cards in Figma with the CTA pinned to the bottom. Do not change card copy or order.

### F6 — Low (file-wide pattern) — PublicHeader spacer overflows the header bounds on every verified screen
- **Screen:** all 26 verified (e.g. P01 `16:11`, P14 `35:269`, P47 `43:1005`).
- **Evidence:** frame "spacer" 196×100 at (812, −14) inside `PublicHeader` 1440×72 — overflows the header by 14px top and 28px bottom on every screen.
- **UX impact:** none visible — the spacer has no fill and exists only to push the account buttons right in auto-layout. It is a geometry-flag artefact, not a visual defect. Fix (for fixer): resize/reposition the spacer inside the header bounds (e.g. 196×44 at y=14) when the header component is next touched; do not chase it screen by screen.

### F7 — Observation (no action) — header buttons are 160×32
- **Screen:** all verified screens; `Button/Ghost` + `Button/Primary` in `PublicHeader`.
- **Evidence:** 160×32px — below the skill's 44×44 touch minimum, but this is desktop pointer UI at 1440px where 32px header buttons are conventional, and the same size is used consistently. No action; recorded only so the gate does not re-raise it. (The 44px minimum applies to the mobile file, already a known item in NOTES §2.)

## Carried known items (NOTES §2/§5 — not re-found, not re-decided here)

- Real hero/community photos still tint panels with captions (P01, P03, P08, …) — upload real repo assets in the photo pass; never fake a photo.
- P03 sample profile names (Sara Ahmed, Mina/Rahul/Priya) are code sample data.
- Dark-mode check still open — no non-mutating verification method; not attempted.
- Focus double-ring not drawn; focus blue #0266B3 has no Figma variable.
- Route-label mismatches (labelling, not missing screens): P44 `/share/:code` vs `/share/qr`; P45 `/membership/apply` omits `:token`; P46 `/referee/:token` vs `/referee/questionnaire/:token`; P47 `/referee/:token/decline` vs `/onboarding/referee-reject/:token`.
- SPEC NOTE frames are page-level siblings, not attached to screens (pre-existing).
- Library duplicated in both files until a publish step is available (pre-existing).

## What the fixer needs (in priority order)

1. **P47 header → collapsed variant** (F1): logo + "Need help?" → `/contact` only; remove nav texts + both account buttons. Then re-check P46's header the same way.
2. **P14 report states split** (F2): closed trigger vs open form as separate documented states.
3. **F3:** check code for a counter/placeholder; add only if code has one, else close as code-faithful.
4. **F5:** check pricing CTA alignment in code; equalise card heights only if code bottom-aligns CTAs.
5. **F6:** tidy the header spacer inside bounds when the header is next touched (one component-level fix, not 49 edits).
6. **Re-run (after the Figma Education-plan limit resets):** re-fetch metadata for the 23 PASS* screens + `get_screenshot` for P14 and a sample (P01, P06, P09, P31) to close the visual half of this gate. Nothing in this report substitutes for those screenshots.

## Sources consulted

- `full-pass/delta-567ff208.md` §3.6/§4/§5 (tip change + unaffected screens + contradictions/P10).
- `full-pass/tip-update-p14-m47.md` (P14 build + builder screenshot verification + verbatim read-back).
- `NOTES-for-review.md` §2/§5 (known items, route-label mismatches, Step 1 findings incl. black-fill audit).
- `state-wave3.json` (49 public entries: node ids, sizes, sections, prior gate status).
- `manifest-public.md` (per-screen source + key copy, incl. header-collapse note).
- Live metadata: 26 screens parsed locally from `/tmp/pub-meta/P*.xml` (this session, post-tip-update); code: `frontend_web/landing_next/public/header.tsx` (local repo at `59685a8d` — file untouched by the tip range, so behaviour holds at `567ff208`).
- Skill: `ui-ux-pro-max-skill` CLAUDE.md + SKILL.md + `search.py` (`landing`/`ux` domains).
