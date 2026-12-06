# Per-page marketer review — PUBLIC batch (P01–P49), branch tip 567ff208

- **File:** Public `vEWO5rnUbT3nrjBQsH99TY`, page "01 — Public screens" (16:2)
- **Branch tip reviewed:** `567ff208` (PR #283, branch `phase3/acceptance-20261202`)
- **Reviewer role:** per-page marketer (Step 2, Front Package). Review only — no Figma edits made.
- **Date:** 2026-12-02
- **Inputs read first:** `full-pass/delta-567ff208.md` §3.6/§4 (P14), `full-pass/tip-update-p14-m47.md`,
  `state-wave3.json` (all 49 public entries). `full-pass/NOTES-for-review.md` does **not exist**
  (referenced in the task as §2/§5) — the P03 sample-names flag was instead sourced from
  `state-wave3.json` open items + gatesBatch1 gate 9 note, quoted in F5 below.
- **Tip change in this batch:** P14 only (new "Report listing" section + "No photo available" copy).
  No other public screen changed at the tip (delta §4: "Screens explicitly NOT affected: P01–P13, P15–P49").

## Evidence tiers — read before trusting any verdict

| Tier | Screens | What it means |
|---|---|---|
| **A — live metadata, this task** | P01, P02, P03, P04, P05, P06, P07, P11, P13, P14, P19, P27 (12) | `get_metadata` read fresh on 2026-12-02; every text node on the frame extracted and judged. |
| **B — build record, not re-read live** | All other 37 | Judged from `state-wave3.json` (screen record: route, source file, "CODE won" content summary, fixes applied, screenshot-verified-at-build status). Content is verbatim-from-code per the build record, but copy was **not** re-read from Figma in this task. Verdicts are marked **(provisional)**. |

## Figma rate limit — why Tier B exists (and why there are no fresh screenshots)

The Figma MCP Education plan allows **200 tool calls/day, 10/minute** (Figma docs,
developers.figma.com/docs/figma-mcp-server/rate-limits-access/). During this review the
account hit that limit: the first 7 `get_metadata` calls succeeded, then calls began failing
with *"You've reached the Figma MCP tool call limit on the Education plan"*, and a slow
retry (15 s spacing, then 45 s back-off) still failed on every call. Many sibling agents are
firing Figma calls concurrently on the same account, so the shared daily budget is exhausted.
Per the task instruction I paused, retried once, and did **not** hammer: no further Figma
calls were made after the retry failed, except one single probe scheduled ~20 min later
(see "Probe" below). **No fresh screenshot was obtained in this task** — every
`get_screenshot` attempt (mine and a sibling's P14 attempt at 2048px) returned the same
limit error. For P14, the builder's own post-edit screenshot verification in
`tip-update-p14-m47.md` ("section renders correctly — both secondary buttons, label, empty
textarea, no clipping or overlap") is the visual evidence, plus fresh P14 metadata read in
this task (frame now 1440×1609, report section present). All other screens rely on their
build-time screenshot verification (recorded in `state-wave3.json`).

**Method limit that applies to every screen:** `get_metadata` returns text-node names but
does **not** expand INSTANCE contents, so button labels that live inside Button-component
instances (e.g. the P01 hero CTA, header Log in / Create account) were not visible in the
metadata. Where a CTA could not be confirmed from text nodes, the verdict says so and the
screenshot re-check (once the quota recovers) should confirm it.

## Verdict summary

- **PASS: 48 / 49** (12 Tier A, 36 Tier B provisional)
- **FAIL: 1 / 49** — P07 (one sentence of internal-documentation language in buyer-facing copy; see F2)
- **No copy was changed by this review.** All findings are reported for fixers; contradictions
  and P10 are recorded only, per instructions (no movement at this tip — delta §5).

## Per-screen table

| Screen | Verdict | Reason (one line) |
|---|---|---|
| P01 — Home (/) | **PASS** | Hero value prop + dual boards + role picker + FAQ + final CTA all clear; hero photo is a tint-panel caption, not a real photo (F1). |
| P02 — Shifts board | **PASS** | Headline, filters and "Browse first. Apply when ready." are clear; board shows 1 live shift — thin content is a marketplace-density fact, not a copy defect (F6). |
| P03 — Talent board | **PASS** | "Good people. Great possibilities." sells to owners; "Browse before you connect" + sign-in gate clear. Sample profile names flagged, not invented (F5). |
| P04 — Shared shift | **PASS** | Honest dynamic gate ("from the shared link", no invented specimen); sign-in CTA is the primary action. |
| P05 — Organisation profile | **PASS** | "Looking for work?" cross-sell into the boards works; "Loading and not-found states" text needs a visual check that it reads as annotation, not page copy (F2). |
| P06 — Pricing | **PASS** | Fees exact and transparent; staff-free line prominent; cancellation % clear. American spellings "Centralized / organization" off-brand for AU (F3). |
| P07 — Organisation pricing | **FAIL** | Enquiry CTA is clear, but the "What determines the plan?" paragraph says "The current page does not invent a per-store enterprise price" — internal-documentation language facing a buyer (F2). |
| P08 — Marketplace | **PASS** (provisional) | Hero + catalogue + search/category filters + ethical strip; hero/workwear photos are tint panels (F1). |
| P09 — Add marketplace item | **PASS** (provisional) | 8-step wizard, verbatim step titles; condition/delivery fields clear for sellers. |
| P10 — My marketplace listings | **PASS** (provisional) | API-driven rows, labelled dynamic, no invented listings; functional, not a selling page. |
| P11 — My marketplace exchanges | **PASS** | Empty state "No exchanges yet." + eligibility line clear; one spec-speak line about permissions re-checked on every request (F2). |
| P12 — Internal transfers | **PASS** (provisional) | NEW in #281, body copy confirmed line-by-line; propose-transfer form verbatim. |
| P13 — Catalogue suggestions | **PASS** | Purpose, permission checkbox and review promise all clear; "ordinary, non-medicine product" is slightly odd wording but understandable. |
| P14 — Marketplace listing detail | **PASS** | Report section well placed after enquiry CTA, label + success/error copy verbatim; "No photo available" exists only in the States frame, not in the gallery (F4). |
| P15 — Private ethical exchange | **PASS** (provisional) | 3 access steps verbatim; hero buttons rebuilt so labels don't clip. |
| P16 — Ethical marketplace | **PASS** (provisional) | H1 "Restricted medicine stock exchange" + 4 overview cards; permission-gated framing is clear. |
| P17 — Ethical access | **PASS** (provisional) | Blocker panel + premises application fields (PBS no., phone/email, evidence) + admitted state; gate flow clear. |
| P18 — Ethical inventory | **PASS** (provisional) | Permission-scoped lots, labelled dynamic, no invented medicine data; functional. |
| P19 — Ethical my listings | **PASS** | Own-listings status + actions clear; "New listings start from 'Prepare selected medicine stock'" is procedural but accurate. |
| P20 — Ethical new listing | **PASS** (provisional) | Composer fields verbatim (reference product, lot, intact packs, external settlement). |
| P21 — Ethical transfers | **PASS** (provisional) | State-action ladder verbatim (Review and agree → Authorise dispatch → Record dispatch → Record receipt); progression obvious. |
| P22 — Community hubs | **PASS** (provisional) | Six hub cards + read-open notice verbatim; sells the community plainly. |
| P23 — Hub detail | **PASS** (provisional) | Pharmacist Hub instance, ABOUT lines verbatim; posts/polls labelled dynamic, no invented posts. |
| P24 — Hub post | **PASS** (provisional) | Actions + report form (max 500) + "Report received. A publisher will review it." all clear. |
| P25 — Blog | **PASS** (provisional) | Hero + listing copy verbatim; empty/unavailable states documented. |
| P26 — Blog article | **PASS** (provisional) | Byline / read-time / comments / share structure clear; standard article template. |
| P27 — News | **PASS** | "Stay informed. Stay connected." + topics + "A new conversation starts here." empty state; clear and inviting. |
| P28 — News article | **PASS** (provisional) | Same article template as P26 with news back-link and topic. |
| P29 — Learning | **PASS** (provisional) | All 8 role pathways verbatim; sells learning by role. |
| P30 — Paediatric calculator | **PASS** (provisional) | Real regimen data, source-linked (RCH), weight-dependent amounts; clinical accuracy out of marketer scope. |
| P31 — Login | **PASS** (provisional) | Default form + 2FA challenge state "Verify it's you" (email / authenticator / backup code) clear. |
| P32 — Register | **PASS** (provisional) | Role picker + EXPLORER newcomer/DOB note clear; role descriptors are functional, not AI-sounding. |
| P33 — Email OTP verify | **PASS** (provisional) | Verify / resend / correct-email flows verbatim and clear. |
| P34 — Mobile verify | **PASS** (provisional) | Mobile + OTP fields, resend, identity-details step clear; test-mode code line should be confirmed as a state, not default (F8). |
| P35 — Mobile checkout return | **PASS** (provisional) | "Opening the app…" + Play / App Store fallbacks; honest interstitial. |
| P36 — Password reset request | **PASS** (provisional) | Email + Send Reset Link; success/error copy verbatim. |
| P37 — Set new password | **PASS** (provisional) | New + confirm with show/hide, "Passwords do not match", token-in-URL note. |
| P38 — Terms of service | **PASS** (provisional) | Shell only (title, meta, loading); body is API-served so readability cannot be judged from Figma (F10). |
| P39 — Privacy policy | **PASS** (provisional) | 9-block InformationVisibility verbatim incl. the +1 referee paragraph new in #281. |
| P40 — Account deletion | **PASS** (provisional) | 4 sections + PAUSED / DELETION_PENDING / cleanup-pending alerts verbatim; appropriately serious, clear. |
| P41 — Contact | **PASS** (provisional) | Form + access-request variant + unavailable-session + Retry; CTA clear. |
| P42 — Publishing workspace | **PASS** (provisional) | Content / Moderation / Team tabs + draft/editor cards + empty state; clear for publishers. |
| P43 — Accept invite | **PASS** (provisional) | Accept card + expired/invalid invite copy verbatim; clear. |
| P44 — Share QR | **PASS** (provisional) | Copy link + disclaimer + invalid-code state; QR is a labelled placeholder, correctly no fake QR drawn. |
| P45 — Membership apply | **PASS** (provisional) | Pharmacy / role / TFN-or-ABN / DOB fields + pay note + DOB helper verbatim. Flagged VITE-ONLY on screen — scope question, see F9. |
| P46 — Referee questionnaire | **PASS** (provisional) | Sign-in note, name / relationship / reference fields, decline link; clear for referees. |
| P47 — Referee reject | **PASS** (provisional) | Optional reason + confirm decline + "Open questionnaire instead" + candidate-visibility note; gives the referee an out. |
| P48 — Dashboard gate | **PASS** (provisional) | All 3 states verbatim (loading / temporarily unavailable + Try again / Access unavailable + Request access). |
| P49 — 404 | **PASS** (provisional) | "Page not found" / "This page isn't here." + Go to homepage; clear. |

## Findings list

### F1 — Real photos still tint panels with captions (P01, P02, P03, P08) — Medium
- **Evidence:** P01 hero text node "Photo: pharmacy professional in a bright community pharmacy";
  P02/P03 same pattern; P08 hero/workwear "tint panels with captions (real assets
  marketplace-hero.png / pharmacy-workwear-reference.jpg to be uploaded in a later pass)"
  (`state-wave3.json`, P08 record). This is the known open item from the build
  ("Real hero/community photos still tint panels with captions").
- **Marketer read:** the home hero, both boards and the marketplace hero all sell with a
  coloured panel + a caption describing a photo instead of a photo. It reads as unfinished
  to a first-time visitor and weakens the two highest-traffic selling pages (P01, P08).
  Nothing to fix in copy — needs the real assets uploaded / live capture. Do not fake photos.
- **Screens:** P01, P02, P03, P08.

### F2 — Internal-documentation language in user-facing copy (P07 FAIL; P11, P05) — Medium
- **P07 (FAIL):** "What determines the plan?" paragraph, verbatim from live metadata:
  "Organisation pricing is intentionally enquiry-based. **The current page does not invent
  a per-store enterprise price**: structure, pharmacy count, admin access, rollout needs and
  support requirements all affect the setup." A buyer should never be told what "the current
  page" does or doesn't invent. Reword to buyer-facing language (e.g. "Organisation pricing
  is tailored to your setup — structure, pharmacy count, admin access, rollout needs and
  support requirements all affect the price. Tell us how you operate and we'll come back
  with a commercial setup."). Everything else on P07 passes; the CTA "Ask about organisation
  pricing" is clear.
- **P11 (PASS with finding):** "Purpose-built marketplace permissions are checked again on
  every request and transition." — engineering assurance phrased as spec, not a benefit a
  seller understands. Suggest plain language or removal.
- **P05 (PASS, verify visually):** a section headed "Loading and not-found states" with
  "Loading shows skeleton blocks for the cover and the two content panels. An unknown slug
  shows the not-found page." If that renders as page content rather than a separated states
  annotation, it will confuse visitors. Confirm visual separation on screenshot re-check.
- **Screens:** P07 (FAIL), P11, P05.

### F3 — American spellings on the P06 Organisation card — Low
- **Evidence (live metadata):** "Centralized pharmacy management across one organization."
  and "Organization shift operations, chat, and pharmacy hub workflows." Australian product,
  Australian audience — should be "Centralised" / "organisation" (the page title itself uses
  "Organisation"). One-word fixes, no meaning change.
- **Screen:** P06.

### F4 — P14: "No photo available" is documented, not rendered in the gallery — Medium
- **Evidence:** fresh P14 metadata (frame 1440×1609, post-tip): gallery node `35:278` holds
  only the structural caption "Listing photos — up to 6, from the seller"; the new copy
  "No photo available" exists only as a States-frame line (`51:584`, per
  `tip-update-p14-m47.md`). The tip update itself records this: "The old placeholder copy
  'Image awaiting approval' has no node in the Figma build… The new 'No photo available' copy
  is therefore recorded in the States frame."
- **Marketer read:** the Report listing section itself is good — well placed directly after
  the enquiry CTA, label "Why are you reporting this listing?" is plain, "Submit report" /
  "Sending report…" / "Report submitted. Reference: {reference}" and the six error lines are
  verbatim and clear. But a buyer opening a photo-less listing sees an empty gallery with a
  structural caption, not a clear "No photo available" message — a trust gap on the exact
  screen where trust matters most. Fixers: render the "No photo available" state inside the
  gallery (or confirm the live product does and the mirror is just missing that state).
- **Screen:** P14 (the tip-change screen). P14 otherwise PASSES.

### F5 — P03 sample profile names — flag only, do not invent identities — Low (known item)
- **Evidence:** `state-wave3.json` P03 record: "Profile names are SAMPLE data from code assets
  (Sara Ahmed = Card/Talent default; Mina/Rahul/Priya = pharmacist photo asset names) — live
  board identities were not captured and must be replaced with real data when captured."
  Same flag in open items: "P03's sample profile names stay flagged until live data is
  captured (do not invent identities)."
- **Marketer read:** the board copy itself sells well; the risk is only that sample names
  could be mistaken for real people. No copy change — replace with live board data at capture.
- **Screen:** P03.

### F6 — Thin live content on the two boards (P02: 1 shift; P03: 4 professionals) — Observation, not a Figma defect
- **Evidence (live metadata):** P02 "1 shift available" / "Showing 1–1 of 1"; P03 "4 professionals
  available". Both screens handle it honestly (no invented listings/profiles) and the CTAs
  ("Browse first. Apply when ready.", "Browse before you connect") are well written for a
  thin board. But a first-time visitor sees a nearly empty marketplace — the sell is weak
  until the boards fill. This is a launch-density / seeding issue for Eslam, not a design fix.
- **Screens:** P02, P03.

### F7 — P01 FAQ hedge: "may be required" — Trivial
- **Evidence:** "Choose Find a Shift to open the public shift board, or Find Talent to explore
  the public talent board. Account registration may be required to apply or connect."
  "May be" hedges a fact the product knows (registration IS required to apply/connect — P02/P03
  say so plainly). Tighten to "You'll need an account to apply or connect." if the product rule
  is unconditional.
- **Screen:** P01.

### F8 — P34 test-mode code line — verify it is a state, not the default — Low
- **Evidence:** `state-wave3.json` P34 record: "Mobile + OTP fields, resend, identity-details
  step, test-mode code line verbatim."
- **Marketer read:** if a test code is visible on the default state of a public verify screen
  it will confuse real users (and looks like a leak). Confirm on screenshot that it only
  appears in the test-mode state.
- **Screen:** P34 (provisional — not re-read live).

### F9 — P45 flagged VITE-ONLY on screen — scope question for the parent, not a copy fail — Low
- **Evidence:** `state-wave3.json` P45 record: "Flagged VITE-ONLY on screen."
- **Marketer read:** the form copy itself is clear (pharmacy / role / TFN-or-ABN / DOB + pay
  note + DOB helper). The flag implies the page exists only in the Vite app, not the Next
  public site the Figma file mirrors — confirm whether P45 belongs in the public file at all.
- **Screen:** P45 (provisional).

### F10 — P38 Terms shell only; body readability unverifiable from Figma — Low
- **Evidence:** `state-wave3.json` P38 record: "body is versioned from the API so no body text
  invented — shell shows title, meta and loading state."
- **Marketer read:** correct not to invent legal text; but no marketer judgement on the actual
  terms copy is possible from this mirror. Re-check against the live API-served body.
- **Screen:** P38 (provisional). Same caveat, lesser degree, for P39 (policy body API-served;
  the InformationVisibility section itself is verbatim and clear).

## Cross-screen notes (not findings against any one screen)

- **Reader split is handled well:** owner-facing pages (P01 owner sections, P05, P06, P07,
  P03) sell coverage/control; locum-facing pages (P02, P04, P29) sell choice/flexibility;
  explorer pages (P01 role picker, P32 EXPLORER note) welcome newcomers. No page addresses
  the wrong reader.
- **Value prop is instant on the selling pages:** P01 ("Locum shifts. Pharmacy teams. Better
  together."), P02 ("Locum pharmacist shifts & pharmacy jobs"), P03 ("Good people. Great
  possibilities."), P06 (fees up front), P08 (marketplace + ethical strip). The utility and
  legal pages (P09–P13, P16–P21, P31–P49) correctly don't oversell — they are clear and
  functional, which is the right register for forms, gates and states.
- **No off-brand claims found:** no "no fee if unfilled" claim, no Brisbane $4.50 price, no
  market/quality claims (consistent with the Batch 1 gate 5 note). No AI-writing tells
  ("seamless / elevate / unlock") in the copy read.
- **Header/footer consistency:** the same nav (The platform / Who it's for / How it works /
  Pricing / Resources), tagline ("The people behind every pharmacy. The platform bringing
  them together.") and "Ready when you are / Log in / Create account" footer appear across
  all Tier A screens — good wayfinding for a public visitor.
- **Contradictions / P10:** no movement at this tip (delta §5) — recorded only, not judged here.
  None of the 6 v2-trace contradictions touches a public screen except via P03-adjacent talent
  gating (backend-only, no copy change).

## Probe (rate-limit recovery check)

One single `get_metadata` probe (P08, node 32:372) was scheduled ~20 min after the retry
failed, to test whether the limit is per-minute rather than the 200/day cap. **Result:
STILL LIMITED at 03:23 UTC 2026-12-02** (probe fired 03:23:04 UTC, error text identical:
"You've reached the Figma MCP tool call limit on the Education plan"). The daily budget is
exhausted — no further Figma calls were made after this single probe. All Tier B verdicts
stay provisional and the screenshot re-check should be re-run by the parent once the daily
budget resets (next UTC day).

## What fixers should do next (in order)

1. **P07:** reword the "What determines the plan?" paragraph to buyer-facing language (F2).
   One sentence; nothing else on the screen changes.
2. **P06:** "Centralized" → "Centralised", "organization" → "organisation" (×2) (F3).
3. **P11:** reword or drop the permissions sentence (F2).
4. **P14:** render "No photo available" inside the gallery for the no-photo state (F4) — or
   confirm the live product already does and note the mirror gap.
5. **P01:** tighten the FAQ "may be required" line (F7, trivial).
6. **Visual re-check (once the Figma daily budget resets):** fresh screenshots of P01, P02,
   P03, P06, P08, P14 (hero CTA labels inside button instances, P05 states separation,
   P34 test-mode line) + metadata re-read of the 37 Tier B screens to lift the
   "(provisional)" qualifier.
7. **Not this pass:** real-photo upload (F1) and live board seeding (F6) are separate work
   (assets / launch), not copy fixes; P03 sample names (F5) change only at live capture.

## Limitations (stated plainly)

- 37/49 verdicts are provisional (Tier B) — judged from the build record, not re-read live.
- No fresh screenshot was obtained for any screen in this task (rate limit, shared account).
- Button labels inside component instances were not visible in metadata; hero CTAs are
  judged from surrounding text + build record, not from the rendered button.
- Live verification is pending (deploy limited) — this review is from-code, as instructed.
- `full-pass/NOTES-for-review.md` does not exist; its §2/§5 could not be consulted.
