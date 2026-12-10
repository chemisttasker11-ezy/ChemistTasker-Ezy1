# Front Package Step 2 — COPY / HUMANIZER review: PUBLIC batch (P01–P49)

- **File:** Public `vEWO5rnUbT3nrjBQsH99TY`, page "01 — Public screens" (16:2)
- **Code ref:** `567ff2081726161590b4cc8e980d64bd5a6a3992` (PR #283, branch `phase3/acceptance-20261202`)
- **Reviewer role:** trio-c (copy/humanizer). Read-only in Figma; no edits made.
- **Date:** 2026-12-02
- **Humanizer skill applied:** `~/workspace/custom-skills/humanizer/SKILL.md` v4.0.0 (§1–§26, strongest first).

## Verdict summary

| | Count |
|---|---|
| Screens reviewed | **39 of 49** |
| **PASS** (drawn copy verbatim; findings are lows / coverage notes only) | **25** |
| **FAIL** (drawn copy wrong, invented, paraphrased, or core screen copy missing) | **14** |
| **NOT VERIFIED** (no Figma text retrievable — rate limit, see §Method) | **10** |

- **PASS:** P03, P04, P05, P06, P07, P08, P12, P13, P14, P15, P21, P22, P23, P24, P25, P26, P27, P28, P29, P30, P33, P34, P35, P36, P38
- **FAIL:** P01, P02, P09, P10, P11, P16, P17, P18, P19, P20, P31, P32, P45, P47
- **NOT VERIFIED:** P37, P39, P40, P41, P42, P43, P44, P46, P48, P49

**PASS/FAIL rule used:** a screen FAILs when copy it *draws* is wrong, invented, or paraphrased instead of the code string, or when the copy that *is* the screen's purpose is missing (e.g. P11 exchange detail, P16 Overview articles, P17–P20 ethical workspace content). A screen PASSes when everything it draws is verbatim and only secondary/optional copy is undrawn (recorded as a coverage note, e.g. P08 catalogue strings, P26/P28 article chrome). Dynamic service content (article bodies, talent names, listing rows) is judged on the template copy around it, not on sample values.

## Method and limits — read this first

- **Figma text sources.** Two sources were used per screen: (a) `get_metadata` XML (text-layer *names*, usually carrying the copy); (b) `use_figma` character dumps (`/tmp/dump-b*.json`, `/tmp/dump-bx*.json`, captured 2026-12-02 02:53–02:54) which include actual characters, including text inside Button / Form / TextField / Card instances. Metadata alone cannot see instance labels — where neither source shows a label, the report says so rather than passing it.
- **Code sources.** All code strings checked against `get_file_contents` at full SHA `567ff2081726161590b4cc8e980d64bd5a6a3992` (short ref `567ff208` does not resolve). Manifest `manifest-public.md` (#281 head) used only as a pointer; every finding below was re-checked against the tip code. Do **not** use the local clone `~/workspace/chemisttasker-figma-build/repo` (older head).
- **Rate limit — the 10 unverified screens.** The Figma MCP Education plan allows 200 read calls/day, 10/minute, shared across all parallel agents. The quota was exhausted during this review: a paced retry script (`/tmp/pub-meta/fetch2.sh`, 65 s sleeps, 2 attempts per screen) ran ~12 min and retrieved only one further screen; a direct `get_design_context` call on P14 at ~03:11 UTC returned the plan-limit error verbatim. The script was stopped (03:10 UTC) to stop burning shared quota. The 10 screens below need a quiet window / quota reset to review — **they are NOT passed, they are unreviewed**:
  - P37 Set new password — `/reset-password/:uid/:token`
  - P39 Privacy policy — `/privacy-policy`
  - P40 Account deletion — `/account-deletion`
  - P41 Contact — `/contact`
  - P42 Publishing workspace — `/content`
  - P43 Accept publishing invite — `/content/invite/:token`
  - P44 Share QR — `/share/qr` (Vite-only)
  - P46 Referee questionnaire — `/referee/questionnaire/:token`
  - P48 Dashboard gate — `/dashboard`
  - P49 Not found — 404
- **P14 States lines not character-verified.** The tip doc claims States lines 51:586 (all 6 error strings) and 51:587 ("Sending report…") hold full text in characters while layer *names* show only the first string / a truncation. The `get_design_context` call that would confirm this hit the rate limit (see above). Recorded as open verification, not as a pass of those two lines.
- **Live verification pending.** All findings are from-code; nothing was verified on staging (deploy limited).
- **Contradictions / P10.** Not changed; none of the findings below is a contradiction or P10 item. The M106 accept-dialog copy question and the P10 restriction ladder remain open product decisions for Eslam and are untouched here.

## Humanizer assessment (whole batch)

No §1–§5 AI-writing tells (not-X-but-Y, staged openers, closers, "delve", etc.) were found in the code copy itself — the code register is neutral/technical, and verbatim code copy needs no humanizer rewrite. **Every humanizer-relevant case in this batch is a builder-written line standing where code copy belongs.** The fix in each case is the same: replace the builder line with the exact code string listed in the findings (do not reword, do not "improve" the code string). No rewording is proposed anywhere in this report that is not itself a verbatim code string.

Two batch-wide patterns the fixers should apply everywhere:

1. **Metadata description used as a visible sub-heading** (P04, P05, P31, P32, P33, P34, P36, P45-adjacent): page `metadata.description` is rendered as the screen's subtitle. It is the code's own text, so it is not *wrong*, but it is SEO/meta copy presented as UI copy. Not failed on this alone; flagged per screen. If the design intends a real subtitle, it should be written as UI copy in code, not lifted from metadata.
2. **Builder annotation / summary lines** (present on most screens, e.g. "One template serves all six hubs…", "Loading shows skeleton blocks…", "Purpose-built marketplace permissions are checked again…"): these are documentation inside SPEC frames, not UI copy. They are fine as annotations **if** they stay in SPEC frames and are never mistaken for screen copy. The findings below call out only the annotation lines that sit *in the screen itself* where a user would read them as UI text.

## Per-screen table

| Screen | Route | Verdict | Findings |
|---|---|---|---|
| P01 | `/` (home) | **FAIL** | F-01 (medium): invented persona summary; persona benefits/steps absent |
| P02 | `/shifts/public-board` | **FAIL** | F-02…F-06 (medium): invented heading + count lines; renamed filter labels |
| P03 | `/talent/public-board` | PASS | Notes only: sample names; "Saved cards"/"Signed-in only" are annotation labels |
| P04 | `/shifts/shared/:code` | PASS | Note: metadata description used as sub-heading |
| P05 | `/shifts/:id` (shared shift) | PASS | Note: builder annotation line; metadata-as-sub |
| P06 | `/pricing` | PASS | 2 lows: "AUD $80"/"AUD $40" vs code "AUD80"/"AUD40" |
| P07 | `/pricing/organization` | PASS | Note: factor labels lifted from a paragraph into headings |
| P08 | `/marketplace` | PASS | Coverage gap (medium/low): real catalogue copy not drawn |
| P09 | `/marketplace/new` | **FAIL** | F-09…F-16 (medium): "Submit for review"→"Publish listing"; "Save draft"→"Save as private draft"; paraphrased step copy |
| P10 | `/marketplace/mine` | **FAIL** | F-17…F-19 (medium): "Submit for review"→"Publish listing"; wrong signed-out line; specimen-row paraphrase; missing copy |
| P11 | `/marketplace/exchanges` | **FAIL** | F-20 (medium): exchange-detail copy not drawn at all |
| P12 | `/marketplace/transfers` | PASS | 3 lows: invented heading; invented textarea label; dynamic source→destination rendered as literal |
| P13 | `/marketplace/catalogue` | PASS | — |
| P14 | `/marketplace/items/:id/:slug` | PASS | 4 lows + 1 open verification (States lines 51:586/51:587 characters not read back) |
| P15 | `/marketplace/medicines` | PASS | — |
| P16 | `/marketplace/ethical` (home) | **FAIL** | F-21 (medium): all 4 Overview articles missing |
| P17 | `/marketplace/ethical/access` | **FAIL** | F-22…F-26 (medium): label mismatches; admitted-state paraphrase; owner grant form missing |
| P18 | `/marketplace/ethical/inventory` | **FAIL** | F-27 (medium): inventory forms not drawn; "Reserve" misplaced |
| P19 | `/marketplace/ethical/mine` | **FAIL** | F-28 (medium): Mine content missing |
| P20 | `/marketplace/ethical/new` | **FAIL** | F-29 (medium): Composer fields not drawn; "Settlement is external." is not UI copy |
| P21 | `/marketplace/ethical/transfers` | PASS | Lows: empty state absent; state line capitalised/compressed; builder mash-up line |
| P22 | `/hubs` | PASS | — |
| P23 | `/hubs/:hub` | PASS | Note: builder annotation line |
| P24 | `/hubs/posts/:id` | PASS | Note: builder annotation line |
| P25 | `/blog` | PASS | 2 lows: "Clinical & CPD learning" topic chip missing; curly-’ vs straight-' apostrophe |
| P26 | `/blog/:slug` | PASS | Coverage lows: related heading, aside, source box, breadcrumb not drawn |
| P27 | `/news` | PASS | 1 low: "Clinical & CPD learning" topic chip missing |
| P28 | `/news/:slug` | PASS | Coverage lows: same as P26 |
| P29 | `/learning` | PASS | 1 low: "Role pathways" is a builder heading (no code equivalent) |
| P30 | `/calculator` | PASS | 3 lows: builder-written summary lines; label dash formatting |
| P31 | `/login` | **FAIL** | F-30…F-33 (medium): "Remember me"→"Keep me signed in"; "Forgot password?"→"Forgot Password?"; invented register link; missing 2FA copy |
| P32 | `/register` | **FAIL** | F-34…F-36 (medium): submit "Create account"→"Register"; "Log in"→"Login"; "I accept"→"I agree to the" |
| P33 | `/otp-verify` | PASS | Lows: "Email from registration" is a placeholder description, not code copy |
| P34 | `/mobile-verify` | PASS | Lows: "Enter the code" has no code placeholder; mobile placeholder wrong; "Send Code" button not drawn |
| P35 | `/mobile-checkout-return` | PASS | — |
| P36 | `/password-reset` | PASS | Lows: "Enter your email" has no code placeholder; "Back to log in" is not in code |
| P37 | `/reset-password/:uid/:token` | NOT VERIFIED | — (rate limit) |
| P38 | `/terms-of-service` | PASS | Notes: annotation lines are builder documentation, fine in SPEC frames |
| P39 | `/privacy-policy` | NOT VERIFIED | — (rate limit) |
| P40 | `/account-deletion` | NOT VERIFIED | — (rate limit) |
| P41 | `/contact` | NOT VERIFIED | — (rate limit) |
| P42 | `/content` | NOT VERIFIED | — (rate limit) |
| P43 | `/content/invite/:token` | NOT VERIFIED | — (rate limit) |
| P44 | `/share/qr` | NOT VERIFIED | — (rate limit) |
| P45 | `/membership/apply/:token` | **FAIL** | F-37, F-38 (medium): pay note paraphrased; subtitle invented |
| P46 | `/referee/questionnaire/:token` | NOT VERIFIED | — (rate limit) |
| P47 | `/onboarding/referee-reject/:token` | **FAIL** | F-39, F-40 (medium): page title + decline-confirmation copy missing; sub-heading invented; candidate-notify paraphrase |
| P48 | `/dashboard` | NOT VERIFIED | — (rate limit) |
| P49 | 404 | NOT VERIFIED | — (rate limit) |

## Findings list

Severity: **Medium** = wrong/invented/paraphrased drawn copy, or core screen copy missing (fix before the batch is called done). **Low** = wording nit, annotation label, or secondary copy not drawn. Every "Fix" below is a verbatim code string — apply it exactly, do not reword.

### P01 — Home (FAIL)

**F-01 (Medium) — invented persona summary; persona benefits/steps absent.**
- Figma: "Made for your role. Owner, pharmacist, pharmacy team and explorer workspaces — each with the steps, tools and checks that fit the role."
- Code: "Made for your role." only (`landing-page.tsx`); the rest of that sentence is builder-written. The persona content that *is* in code — per-role short summaries, benefits checklist and steps (`persona-data.ts`, e.g. "People, rosters and cover.", "The working day in view.") — is not drawn on P01 at all.
- Fix: cut the sentence back to "Made for your role." and draw the code's persona short summaries / benefits / steps, or drop the summary line entirely. Do not keep the invented clause.
- Other P01 copy checked verbatim: hero, boards, features, how-it-works, FAQ, footer; "Web & mobile" (= `Web &amp; mobile`); "Make space for a smoother day" / "Good teams stay in the loop" (code has `<br/>`); "Let's clear things up" (curly ’ in code). Hero buttons "Find a Shift" / "Find Talent" confirmed via character dump.

### P02 — Public shift board (FAIL)

**F-02 (Medium) — invented filter-section heading.**
- Figma: "Find your next shift"
- Code: no such string anywhere. The code's filter label is "Search shifts".
- Fix: replace with "Search shifts" or drop the heading.

**F-03 (Medium) — invented count lines.**
- Figma: "1 shift available" and "Showing 1–1 of 1"
- Code: `ShiftsBoard` renders "Showing {n} opportunities". Neither Figma line exists in code.
- Fix: use the code's "Showing {n} opportunities" pattern.

**F-04 (Medium) — filter labels renamed/simplified vs code** (`FiltersSidebar`, shared-ui).
- Figma "Next 24 hours" → code chip "Starts within 24 hours"
- Figma "Employment type" → code chips "Full-time" / "Part-time" / "Locum" (`EMPLOYMENT_LABELS`)
- Figma "Location" / "Date" → code search placeholder "Role, pharmacy or suburb" and "From" / "To"
- Figma "Role" → code placeholder "Role, pharmacy or suburb"
- Fix: restore the code labels above. ("Minimum hourly rate" ✓ — it is the code aria-label.)

**F-05 (Low, note) — hero art copy verified verbatim** (`hero.tsx`: "Your next chapter starts here.", "Find your people. Find your fit.", "VACCINATION/COMPOUNDING/FRED", "PEOPLE. PHARMACY. POSSIBILITY."). No action.

**F-06 (Low, note) — board copy otherwise verbatim.** No action.

### P03 — Public talent board (PASS, notes only)

- Hero H1/sub, "Browse before you connect" + gated copy verified verbatim (page wrapper props / `PublicTalentBoardPage.tsx`: "Log in to view availability", "You need an account to view candidate availability and request bookings.", "Sign in to save cards privately and find them again from your saved cards filter.").
- "Saved cards" / "Signed-in only" are **not** literal code strings — they describe the saved-cards filter whose code string is the sentence above. Treat as annotation labels, not UI copy. Low.
- Talent card names are Card/Talent instances: "Sara Ahmed", "Mina", "Rahul", "Priya" — sample data (Sara Ahmed = code sample; see NOTES-for-review §2 — do not invent identities). "Photo: pharmacist in a bright community pharmacy" is a builder alt-text note, not UI copy. Low.

### P04 — Shared shift, unavailable (PASS, note)

- Both closed strings exist in code: "This opportunity is no longer accepting candidates." (rendered heading) and "This shift doesn't accept candidates anymore." (fallback closed_reason). "This shared shift is unavailable", "Explore other shifts", "Try again" ✓.
- Note: "Shared shift opportunity" / "View the shared shift details and take your next step." are page **metadata** (title/description) presented as visible H1/sub — same metadata-as-heading pattern as P05/P31 (see batch patterns). Not failed on this alone.

### P05 — Shared shift detail (PASS, note)

- Checked copy verbatim (metadata description used as sub — same pattern as P04).
- "Loading shows skeleton blocks…" is a builder annotation line, not code copy. Low.

### P06 — Pricing (PASS, 2 lows)

**F-07 (Low) — dollar formatting.**
- Figma: "AUD $80 upfront" / "AUD $40 upfront"
- Code: "AUD80 upfront" / "AUD40 upfront" (`<strong>AUD80 upfront</strong> per advertised part-time or full-time vacancy…`, `shared-core/src/domains/billing/locumPricing.ts`, `LOCUM_STANDARD_BOOKING_FEE_TEXT` etc.)
- Fix: drop the space and "$" → "AUD80 upfront", "AUD40 upfront".
- Everything else verbatim, including "Connect up to 5 internal staff per pharmacy", "$5 per additional staff member" (code `$5&nbsp;per additional staff member`), hero lines (PublicHero props), and the US spellings "Centralized"/"Organization" (match code).

### P07 — Organisation pricing (PASS, note)

- Factor labels "Structure / Pharmacy count / Admin access / Rollout needs / Support requirements" appear in code only inside the "What determines the plan?" paragraph — Figma lifts them as separate labels. Words verbatim; presentation choice only. All other copy verbatim (hero = PublicHero props ✓).

### P08 — Marketplace landing (PASS, coverage gap)

**F-08 (Medium/Low) — real catalogue copy not drawn.**
- Figma builder line: "Approved public listings appear here. Listings show an approved role and broad location only." — not in code.
- Code copy (`marketplace-page.tsx`, `marketplace-catalogue.tsx`) **not in Figma**: "Browse approved listings.", "Search by item, then narrow by category or exchange type.", "Search listings", "Category", "Exchange type", "Clear filters", "No approved listings match this view.", "View listing", error "Listings can't load right now." / "This is a service problem, not an empty marketplace."
- Fix: draw the code strings above; delete the builder line.
- Verified verbatim: hero/trade-mode/ethical-strip copy ("Buy, swap or pass on approved work items across Australia's pharmacy community." = `across Australia&apos;s`; "Sell. Swap. Free." + "Give useful items another working life."); category chips ✓.

### P09 — Add marketplace item (FAIL)

**F-09 (Medium) — wizard submit button wrong.**
- Figma (Step 8): "Submit for review"
- Code (`add-item-wizard.tsx`): `{busy ? 'Submitting...' : 'Publish listing'}`. There is no "Submit for review" in the wizard.
- Fix: "Publish listing".

**F-10 (Medium) — wizard draft button wrong.**
- Figma (Step 8): "Save draft"
- Code: `{busy ? 'Saving...' : 'Save as private draft'}` (step-8 heading "Ready to finalize", intro "You can save this listing as a private draft to edit later, or publish it now." — neither drawn in Figma).
- Fix: "Save as private draft"; draw the step-8 heading + intro.

**F-11 (Medium/Low) — signed-out sentence invented; real signed-out copy missing.**
- Figma: "Listing, enquiring and trading need a verified signed-in account. The Add item pathway onl…" — "verified signed-in" has **zero hits** in any fetched code file; the sentence is builder-written.
- Code signed-out gate: H1 "Sign in to add an item" ✓ (drawn), plus "We will return you to this pathway after sign-in." and button "Sign in to list" — **neither drawn**.
- Fix: delete the invented sentence; draw "We will return you to this pathway after sign-in." and the "Sign in to list" button.

**F-12 (Low/Medium) — step-2 mode line paraphrased.**
- Figma: "Mode: Sell — agree on a price · Swap — propose an exchange · Free — pass it forward."
- Code: "Choose whether to sell at a set price, propose an exchange, or give it away freely." (mode options themselves "Sell"/"Swap"/"Free" ✓).
- Fix: use the code sentence.

**F-13 (Low) — step-3 category gate paraphrased.**
- Figma: "Only categories the verified seller role may list are offered."
- Code: "Only categories approved for your verified role and seller context are shown."
- Fix: use the code sentence.

**F-14 (Low/Medium) — step-4 description placeholder paraphrased.**
- Figma: "Describe the item, its condition and what's included"
- Code placeholder: "Describe condition, edition, markings, or included accessories..."
- Fix: use the code placeholder.

**F-15 (Low) — step-4 photos line merges UI copy with an attribute.**
- Figma: "Photos: up to 6 (JPEG, PNG, WebP)."
- Code: "Upload up to 6 images." + `accept="image/jpeg,image/png,image/webp"` (attribute, not visible copy).
- Fix: use "Upload up to 6 images."; the format list is documentation of the accept attribute, not a UI string.

**F-16 (Low) — step-5 audience line + step-6 delivery line are builder summaries.**
- Figma step 5: "Choose who can see and respond to the listing — the verified seller role and the listing's…" — code (PERSONAL): "Select which verified pharmacy roles are eligible to view and respond to this listing." (step heading "Audience & responders" not drawn); (PHARMACY): "Owner-network escalation" / "Pharmacy listings begin safely at your Owned Chain. Select the furthest network circle it may later escalate to." / label "Maximum audience ceiling".
- Figma step 6: "Postage payer and organiser, and whether a postage quote is required prior to agreement." — code labels: "Who pays for postage?" ("Buyer pays" / "Seller pays (included)"), "Who organises postage?" ("Seller organises dispatch" / "Buyer provides shipping label"), checkbox "Postage quote required prior to agreement", "Private pickup instructions (hidden until agreed)". Delivery options "Pickup only" / "Postage only" / "Pickup or postage" ✓; Figma "Delivery method: Pickup" is label + current value (code default renders "Pickup only").
- Fix: draw the code labels/sentences above.
- Verified verbatim on P09: all 8 STEP_TITLES; "Sign in to add an item"; end states "Listing published" / "Draft created" / "Marketplace unavailable"; step-7 preview ("Local pickup", "Review Listing", "Used · 1" — condition state value 'Used', quantity 1); "Continue to Category" / "Continue to Details" ✓.

### P10 — My marketplace listings (FAIL)

**F-17 (Medium) — lifecycle submit button wrong.**
- Figma: "Submit for review"
- Code (`listing-lifecycle-actions.tsx`): `submit: 'Publish listing'`, `withdraw: 'Withdraw'`, `relist: 'Relist and make available'`. ("Withdraw" ✓.)
- Fix: "Publish listing".

**F-18 (Medium) — signed-out line wrong verb.**
- Figma: "Signed out: sign in to view your listings."
- Code: "Sign in to manage your listings"
- Fix: "Sign in to manage your listings".

**F-19 (Medium) — specimen row paraphrased; copy missing.**
- Figma: "Current circle: your pharmacy · Maximum: platform. Pharmacy-owned published listings can w…"
- Code renders "Current circle: {LABELS}. Maximum: {LABELS}." with LABELS "Owned chain" / "Organisation owners" / "All eligible platform owners". "your pharmacy" / "platform" and the trailing sentence are not in code.
- Fix: use the code pattern with the code labels.
- Missing from Figma: "Loading your marketplace listings…", "Reconnect", "Trading is currently blocked", "Refresh", "Add photo", "Schedule", "Escalate to…", "Relisting keeps this listing's audience. Accepted exchanges and transfers stay protected.", "The listing changed or the response was interrupted. Refresh its status or retry this action."
- Verified verbatim: "Your listings" + sub, "No listings yet" / "Add your first item", "Public view", "Books & study · available · version 1" pattern, "draft" chip (publication_status lowercase).

### P11 — My marketplace exchanges (FAIL)

**F-20 (Medium) — exchange-detail copy not drawn at all.**
- Figma shows only shell + empty state + builder summaries. Code (`goods-exchange-manager.tsx`) renders, none of it in Figma: "Exchange conversations", "No messages yet.", "Send", "Proposed terms", "Agreed terms", "Goods amount (AUD)", "Swap details", "Delivery method", "Pickup" / "Postage" / "Pickup or postage", "Postage paid by", "Postage organised by", "Known postage cost (AUD)", "Quote required before agreement", "Delivery notes", "Agreement notes", "Accept terms", "Decline offer", "Cancel interest or offer", "Confirm completion", "Payment and handover are arranged between the parties. The platform charges no goods fee.", "Write a private marketplace message", "This exchange is accepted. Cancelling an enquiry cannot release its reserved goods.", "The exchange changed or the response was interrupted. Refresh its status or retry this action.", "The message could not be sent. Check the conversation before retrying."
- Fix: draw the exchange-detail copy above.
- Builder lines not in code (delete or move to SPEC): "Purpose-built marketplace permissions are checked again on every request and transition.", "Swap proposal — from your exchanges", "Proposals, accept/decline and status appear here. Delivery confirmation: buyer pending; seller pending."
- Verified verbatim: empty state "No exchanges yet.", "An eligible enquiry will appear here without creating a workplace membership.", eyebrow "MY MARKETPLACE", title "Your exchanges."

### P12 — Internal transfers (PASS, 3 lows)

- Figma heading "Propose an internal transfer" — code form heading is "Transfer to an owned pharmacy". Fix to the code heading. Low.
- Figma "Delivery notes for the receiving pharmacy" — the textarea has **no** placeholder in code; the label is "Transport instructions". Fix to "Transport instructions". Low.
- Figma "Source pharmacy → Destination pharmacy" — code renders dynamic `{source.label} → {destination.label}`. The literal is a placeholder, not copy. Low.
- Verified verbatim (`internal-transfers.tsx`): "Internal transfers", "The receiving manager decides whether to accept the goods. The source owner confirms dispatch.", "No transfers are available in your current pharmacy scope.", "Loading transfers…", "Transfer to an owned pharmacy", "Choose destination", "Transport instructions", "Propose internal transfer" (button), "Sign in to view transfers", "Your account could not be checked. Reconnect before viewing transfers.", "Try again", "Back to marketplace"; action labels "Approve receiving", "Decline transfer", "Confirm dispatched", "Confirm received", "Cancel proposal".

### P13 — Catalogue suggestions (PASS)

- All Figma strings verified verbatim against `catalogue-proposals.tsx`: "Catalogue suggestions", "Suggest an ordinary, non-medicine product. Platform staff review the information before it can appear in catalogue lookup.", "Back to marketplace", "Suggest a product", "I have permission to share this product information.", "Suggestion submitted for platform review. It becomes available in the catalogue only after approval.", "Your account could not be checked. Reconnect to view your suggestions.", "Try again", "My suggestions", "For example: the product packaging or manufacturer website".

### P14 — Marketplace item detail (PASS on copy, 4 lows + 1 open verification)

Tip-change screen — checked fully against code at tip (`marketplace-item.tsx`, 12,248 chars) and delta §3.6/§4. Report section + States lines verbatim vs code: "Report listing", "Why are you reporting this listing?", "Submit report" / "Sending report…", "Enter a reason of up to 2,000 characters.", "Check your reason and try again.", "Too many reports. Try again later.", "This request could not be verified. Refresh the page before trying again.", "This listing can no longer be reported here.", "We could not confirm this report. Please avoid submitting it again.", "Report submitted. Reference: {reference}", "No photo available". Also verified: "Sign in to contact seller", "Check eligibility and enquire", "Enquiry sent. The conversation is now in My marketplace.", "Trading actions require current identity, mobile and role checks.", description fallback "Full listing details are available to browse here. Contact remains permission-gated.", "Back to marketplace" (error state) vs "Browse marketplace" (missing state), "Try again", "Loading approved listing", "Buying context" / "pharmacy asset", gallery `images.slice(0,4)` (max 4 shown; upload up to 6).

- **Open verification (not a fail):** States lines 51:586 ("Report — errors") and 51:587 ("Report — while sending…") — layer *names* show only the first error string / truncate mid-word ("Sending rep"). The tip doc claims all 6 error strings are in the line (34 px tall = 2 lines, consistent with full text). **Characters were not read back** — the `get_design_context` call on P14 (35:261) hit the Figma rate limit. Confirm by character read-back in a quiet window; do not treat the layer name as the text.
- **Low (a):** error-state link mislabeled — Figma error line says "Browse marketplace" but the code error-state link is "Back to marketplace" ("Browse marketplace" belongs to the missing state). Fix the label.
- **Low (b):** code assurance line "Trading actions require current identity, mobile and role checks." is not drawn. Draw it.
- **Low (c):** description fallback "Full listing details are available to browse here. Contact remains permission-gated." is not drawn; no description line is drawn at all. Draw it.
- **Low (d):** loading state "Loading approved listing" is not drawn. Draw it.
- **Low (e):** gallery caption "Listing photos — up to 6, from the seller" — code gallery shows max 4 (`images.slice(0,4)`); 6 is the *upload* limit. Fix the caption to the shown maximum (4) or reword to the upload limit without implying 6 are shown.
- Report buttons 51:578 "Report listing" / 51:582 "Submit report" labels verified by tip-doc read-back, not by my own design-context call (rate limit — see open verification).

### P15 — Ethical exchange landing (PASS)

- All strings verbatim vs `medicines/page.tsx`: "PRIVATE ETHICAL EXCHANGE", "Protected stock. Accountable exchange.", "Medicine inventory is available only to admitted pharmacies…", "Check secure access", "Browse public goods", "A separate path for ethical stock.", "The public marketplace never previews medicine names, stock levels, prices, photos or participating pharmacies.", "Verified pharmacy context" / "Access is tied to an approved pharmacy and the person's current authority there.", "Premises admission" / "Required evidence and application status are reviewed before inventory access.", "Scoped permissions" / "Every listing, enquiry, reservation and transfer is checked for that action."

### P16 — Ethical workspace home (FAIL)

**F-21 (Medium) — all 4 Overview articles missing.**
- Figma shows Discovery copy ("Available in your permitted circle" ✓; empty state "No private listings in your current circle." ✓ — code h3, but Figma appends "Only deliberately published stock appears here.", which is builder extension, Low) but **none** of the 4 Overview articles that the home view renders (`ethical.tsx` render(): `view==='home'` returns `<Overview/><Discovery/>`):
  - "Premises admission / PBS/PAN evidence and exact pharmacy scope."
  - "Private inventory / Barcode-backed products and reconciled lots."
  - "Escalation / Chain pharmacies → organisation owners → platform owners. S8 stops at organisation."
  - "Accountable transfer / Request, agreement, authorisation, dispatch and receipt."
- Fix: draw the 4 articles verbatim.
- Figma H1 "Restricted medicine stock exchange" ✓ (v2 h1; old `workspace.tsx` has a different title, "Restricted stock exchange."). Figma sub "Overview of the permission-gated ethical stock exchange for an admitted pharmacy." is builder-written — Low (no code equivalent). Figma line "No medicine names, stock levels, prices or photos ever appear in the public marketplace." is a paraphrase of the P15 step sentence "The public marketplace never previews medicine names, stock levels, prices, photos or participating pharmacies." — Low; use the P15 sentence or delete. No tabs are drawn in Figma; whether the v2 workspace renders tabs could not be confirmed from `ethical.tsx` (no tab bar found in the file read).

### P17 — Ethical access (FAIL)

**F-22 (Medium/Low) — field label wrong.**
- Figma: "PBS approval number"
- Code (`ethical.tsx` `Access()`): label "PBS/PAN approval number"
- Fix: "PBS/PAN approval number".

**F-23 (Medium/Low) — evidence field labels invented.**
- Figma: "Private supporting evidence" + "Upload evidence file"
- Code: label "Private evidence" (file input; no "Upload evidence file" label anywhere)
- Fix: "Private evidence".

**F-24 (Medium/Low) — success message shortened.**
- Figma: "Application submitted for private review."
- Code: `setMessage('Premises application submitted for private review.')`
- Fix: "Premises application submitted for private review."

**F-25 (Medium) — admitted-state body is a paraphrase, not the code sentence.**
- Figma: "Your current identity, premises approval, professional basis and owner or scoped grant aut…" (truncated in dump; full line not retrievable)
- Code admitted panel: "Private access admitted" ✓ (drawn) + "This pharmacy context has passed the current premises, professional and authority checks." — **not drawn**.
- Fix: draw the code sentence; delete the paraphrase.

**F-26 (Medium) — owner grant form not drawn.**
- Code renders a second form for admitted owners: legend "Owner-scoped pharmacy-admin grant", "Assigned administrator", "Choose administrator", action checkboxes ("view chain ethical", "manage own stock", "prepare listing", "request transfer", "approve transfer", "dispatch", "receive" — rendered lowercase from `action.replaceAll('_',' ').toLowerCase()`), button "Create exact grant", success "Exact ethical pharmacy-admin grant created." None of it is in Figma.
- Fix: draw the grant form.
- Other P17 notes: "Complete these access steps" ✓; "Access steps from the pharmacy's admission check appear here — for example, pharmacy appro…" is a builder line (code renders blocker messages dynamically) — Low. Figma sub "Premises admission evidence and application status are reviewed before inventory access." vs code step "Required evidence and application status are reviewed before inventory access." — "Premises admission evidence" swapped in for "Required evidence" — Low; use the code wording. "Submit for review" ✓ (button). "Business phone" / "Business email" ✓.

### P18 — Ethical inventory (FAIL)

**F-27 (Medium) — inventory forms not drawn; "Reserve" misplaced.**
- Figma shows only H1 "Private inventory and import" ✓ + two builder lines ("Medicine lots per admitted pharmacy — permission-scoped, never public.", "Lot rows appear here with intact-pack quantities and reservation actions. Lot contents are…") + "Lot — from the admitted pharmacy" + "Reserve".
- Code (`ethical.tsx` `Inventory()`) renders, none of it in Figma: barcode lookup ("Scan or enter a medicine barcode", placeholder "Barcode", button "Lookup", "Reviewed private product matched." / "No approved product matched."), record-lot form (legend "Record reconciled lot"; "Batch number", "Expiry date", "Intact packs on hand", "Source reference"; button "Record private lot"; "Private lot reconciled."), CSV import form (legend "Import inventory CSV"; "Source name", "CSV file"; button "Stage CSV"; staged note "{n} row(s) staged. No stock changes until commit."; button "Commit reconciled inventory"), lots list (heading "Current private lots"; row "Batch {n} · exp {date} · {qty} available").
- "Reserve" does **not** exist on the inventory screen — reservation is the Discovery/request flow ("Request transfer" button, P16). Figma's "Reserve" on P18 is misplaced.
- Fix: draw the inventory forms above; remove "Reserve" from this screen (it belongs to the Discovery request form).

### P19 — My ethical listings (FAIL)

**F-28 (Medium) — Mine content missing.**
- Figma H1 "My ethical listings" ✓ (h2 in `Mine()` + view h1) but none of the Mine content: empty state "No listings prepared for this pharmacy yet.", button "Prepare stock", row copy (schedule · status, product name, "{circle} → max {circle}", "Owner publish", "Escalate to {label}", "Schedule {label}", "Withdraw", pending-step "scheduled {date}").
- Figma's two descriptive lines ("The pharmacy's own ethical listings, with status and management actions.", "Your ethical listings appear here / Each listing shows its status and the actions its permissions allow. New listings start from 'Prepare selected medicine stock'.") are builder-written, not in code.
- Fix: draw the Mine copy above; delete the builder lines.

### P20 — Prepare ethical listing (FAIL)

**F-29 (Medium) — Composer form fields not drawn.**
- Figma shows H1 "Prepare selected medicine stock" twice (page H1 in Workspace header + form heading inside Composer — **not** a duplication bug) + annotation "New ethical listing form — permission-scoped fields for the admitted pharmacy." + note "Settlement is external. Every listing, enquiry, reservation and transfer is checked for that action."
- Code (`ethical.tsx` `Composer()`) renders, none of it in Figma: legend "Selected stock only", labels "Reconciled lot", "Choose lot", "Quantity", "Mode" (Sale / No-charge transfer / Swap), "Amount AUD", "Maximum audience" (Chain only / Organisation owners / Platform owners), button "Prepare private draft", success "Private draft prepared. The accountable owner must publish it."
- "Settlement is external." is **not UI copy anywhere** — it is the API payload `terms:{settlement:'EXTERNAL'}`. The second sentence is P15 step copy, not Composer copy.
- Fix: draw the Composer fields above; delete "Settlement is external." from the screen.

### P21 — Ethical transfers (PASS, lows)

- "Transfer inbox" ✓ (h1), "Accountable transfer records" ✓ (h2).
- Low: state chain "Requested → Agreed → Authorised for dispatch → Dispatched → Received." matches the code state machine (REQUESTED→AGREED→AUTHORISED_FOR_DISPATCH→DISPATCHED→RECEIVED) but code renders state names lowercase (`replaceAll('_',' ').toLowerCase()`); Figma capitalises — acceptable as documentation, not verbatim UI copy. Note only.
- Low: "Requested · intact packs · version 1" compresses code's separate h3 state + "{n} intact packs · version {n}" paragraph, capitalised — not verbatim. Use the code rendering.
- Low: empty state "No transfer records for this pharmacy." is **absent** from Figma; builder annotation "Transfer records appear here with their state and the next accountable action." stands in its place. Draw the code empty state.
- Low: "Accountable stock transfer list — scoped permissions per listing, enquiry, reservation and transfer." is a builder mash-up (Overview has "Accountable transfer — Request, agreement, authorisation, dispatch and receipt."). Delete or replace with the code sentence.

### P22 — Community hubs (PASS)

- All strings verified verbatim against `landing_next/app/hubs/page.tsx`: eyebrow "Connected by pharmacy", H1 "Find your community.", "Read, learn, and exchange perspectives with people who understand your work.", card eyebrow "Community hub", all six hub labels ("ChemistTasker Hub", "Pharmacist Hub", "Intern Hub", "Pharmacy Team Hub", "New to Pharmacy Hub", "Owner Hub"), "Explore the conversation", notice "Everyone can read these hubs. Verified members can post and interact in the shared hub and their own role hub. Private pharmacy, organisation, and internal staff hubs are accessible only to authorised members."

### P23 — Hub detail (PASS, note)

- Verified verbatim (`hubs/[hub]/page.tsx` → `community-client.tsx`): hub description "A community for pharmacists: clinical questions, practice tips and career conversations.", "No conversations yet" / "A thoughtful question can start something useful.", attachment limit "{name} is larger than the 15 MB attachment limit.", "Search this group", "Remove this post for everyone?", "Report received. A publisher will review it.", "Comments"; composer button "Write something to {label}…" → Figma "Write something to Pharmacist Hub…" ✓; hub labels verified (public→"ChemistTasker Hub", pharmacist→"Pharmacist Hub", intern→"Intern Hub", staff→"Pharmacy Team Hub", explorer→"New to Pharmacy Hub", owner→"Owner Hub"); "Conversation unavailable" is the post-page metadata title ✓.
- Note: "One template serves all six hubs —…" is a builder annotation. Low.

### P24 — Hub post (PASS, note)

- Same file as P23; "Remove this post for everyone?" etc. ✓; "Title when unavailable: 'Conversation unavailable'…" annotation. Low/note only.

### P25 — Blog listing (PASS, 2 lows)

- Low (a): Figma shows only 5 of the 6 topic chips — **"Clinical & CPD learning" is missing**. Code renders all 6 unconditionally (`Object.entries(topics)` in `listing.tsx`; `lib/hub.ts` topics map: practice→'Pharmacy practice', career→'Careers & learning', tga→'TGA updates', industry→'Industry news', community→'Community', learning→'Clinical & CPD learning'). Fix: add the chip.
- Low (b): error string apostrophe — code "We couldn’t load the latest stories." (curly ’) vs Figma "We couldn't load…" (straight '). Fix to the curly apostrophe.
- All other strings ✓: "THE CHEMISTTASKER JOURNAL", "Fresh perspectives. / Better pharmacy days.", "Good ideas. / Shared openly.", "Room to learn. Space to grow.", "A LITTLE INSPIRATION FOR YOUR DAY", "From the journal.", "A new conversation starts here.", "Our team is preparing the first stories. Published articles will appear here.", "The publishing service is temporarily unavailable. Please try again shortly.", "Try again".

### P26 — Blog article (PASS, coverage lows)

- Verified: back link "Back to the journal" ✓ (code `Back to {kind === 'news' ? 'news' : 'the journal'}`; the ← is the ArrowLeft icon), topic chip, "Read and add comments" ✓, "Share" ✓, "{n} min read" pattern ✓ ("5 min read" is an example value), "Article not found" ✓ (metadata title), "Author name · Published date" ✓ pattern.
- Coverage lows (code copy not drawn): breadcrumb "Home / The blog / {topic}"; aside "IN THIS STORY", "A perspective from the ChemistTasker journal.", "Good conversations start with you.", "Have a perspective to add? Meet us in the discussion.", "Add your voice"; source box "Go to the source", "For the original information and any subsequent updates:"; related section eyebrow "KEEP EXPLORING" + heading "A little more to think about." (Figma instead has the builder note "Related reading appears below the article. Comments go through the hubs/community sign-in."). Draw the code strings; the article body/excerpt/title are dynamic service content ("Article title — from the publishing service" etc. is the honest representation — no action).

### P27 — News listing (PASS, 1 low)

- All strings verified against `listing.tsx` (kind=news): "PHARMACY NEWS & UPDATES", "Stay informed. / Stay connected.", "The updates that matter to Australian pharmacy. Follow industry news, explore career opportunities…", "Industry & TGA updates", "Open conversations", "One profession. / Many perspectives. / Your voice belongs here.", "THE CONVERSATION CONTINUES", "Around the pharmacy world.", "Search updates…", "All topics", "A new conversation starts here." / "Our team is preparing the first stories. Published articles will appear here."
- Low: same missing topic chip as P25 — **"Clinical & CPD learning"** not drawn (code renders all 6). Fix: add it.

### P28 — News article (PASS, coverage lows)

- Same findings as P26 (back link "Back to news" ✓, topic "TGA updates", related heading/aside/source box/breadcrumb not drawn). See P26.

### P29 — Learning (PASS, 1 low)

- Verified verbatim (`learning/page.tsx`): "Learn across the pharmacy community.", "Shared resources for everyone, with role-relevant pathways when you are signed in.", "Community discussions", "Blog", "News", "Learning resources", "Editorial resources tagged for learning are shown here.", role pathways (OWNER "Business, leadership and pharmacy operations", PHARMACIST "Clinical practice, career and professional development", Intern / Student / Technician / Assistant / Explorer / Career switcher descriptions), "No learning resources are published yet.", "Published resources tagged with the learning topic will appear here.", error "Learning resources can't load right now." (code `can&apos;t`) / "This is a service problem rather than an empty learning library.", "Try again".
- Low: "Role pathways — shown when signed in" is a builder heading — no code equivalent (the role banner has no heading). Delete or keep only as a SPEC annotation.

### P30 — Paediatric calculator (PASS, 3 lows)

- Verified verbatim (`calculator.tsx`, `data/regimens.ts`, `data/medicines.ts`): "Clinical tools", "Clinical validation pending", "FOR HEALTH PROFESSIONALS", H1 "Small patients. / Clearer calculations." (code has `<br/>`), "Paediatric anti-infectives, with the source behind every calculation.", tabs "Dose calculator" / "Medicine library" / "Sources & scope", "Patient inputs stay in this browser tab", "01 — Patient details", "Age checks eligibility. Measured weight takes priority.", "Enter if available", "Active ingredient", "Amoxicillin", "Dose form & strength", "250 mg / 5 mL suspension", "Transcribe the exact liquid label. Do not substitute a tablet strength or a different combination ratio.", "ORAL REGIMENS", "All available oral regimens are shown below. These are separate treatment options, not instructions to combine them. Confirm the intended indication with the prescriber.", regimen rows from data (amox-aom: "Acute otitis media · antibiotics indicated", 30 mg/kg/dose × 2/day, max 1000 mg/dose, 5 days, source RCH; amox-cap: "Pneumonia · mild, outpatient", 30 × 3/day, max 1000, 3–5 days), "The medicine library", "Sources, scope & limitations", "What this version calculates: selected oral regimens for children aged 1 month to under 18 years…", "What stays outside the calculation: neonates, renal/hepatic adjustments, obesity or adjusted-weight dosing, critical illness and immunocompromise require individual assessment…", "Every active regimen needs independent pharmacist/clinician sign-off before public clinical release."
- Low (a): Figma line "Source-linked doses. Clinical validation pending." — "Source-linked doses." has **zero hits** in code; builder-written. The second clause is real ("Clinical validation pending"). Delete the invented clause.
- Low (b): Figma line "Amount per dose and liquid per dose are calculated from the entered weight. Source: RCH." — "calculated from the entered weight" has **zero hits** in code; the regimen card renders computed dose numbers + a source link. Builder-written paraphrase of the computed rendering. Reword to the code's rendering or drop.
- Low (c): Figma line "Ingredients in scope, with source-transcribed calculations or reference-only entries. Sear…" — **zero hits** in code; builder-written description of the medicine-library tab. Drop or keep as SPEC annotation only.
- Low (d): label formatting — code renders "Age years" / "Additional months" / "Measured weight optional" (label + `<span>`); Figma shows "Age — years" / "Additional — months" / "Measured weight (optional)". Same words; dash/parens are builder styling. Note only.

### P31 — Login (FAIL)

**F-30 (Medium) — checkbox label wrong.**
- Figma: "Remember me"
- Code (`login.tsx`): `FormControlLabel label="Keep me signed in"`
- Fix: "Keep me signed in".

**F-31 (Medium) — forgot-password link wrong capitalisation.**
- Figma: "Forgot password?"
- Code: "Forgot Password?"
- Fix: "Forgot Password?".

**F-32 (Medium) — register link invented.**
- Figma: "Don't have an account?" + "Create account"
- Code: register link is "Register"; submit button is "Login" (or "Verify and sign in" in the 2FA challenge). There is no "Don't have an account?" / "Create account" on the login screen.
- Fix: replace with the code's "Register" link.

**F-33 (Medium) — 2FA copy partly missing / unverified.**
- Verified verbatim: "Welcome Back", "Please enter both email and password", "Verify it's you", "Your sign-in code expired. Sign in again." "Enter the code from your email, authenticator app or backup code." / methods "Email / Authenticator / Backup code" — not yet verified against `login.tsx` 2FA copy (could not be located in the read; flag for the fixer to check).
- Missing from Figma: "Send or resend email code", "Use a different account", "The verification check is unavailable. Please try again later.", "Email recovery code", "Enter the code sent to your email, or wait until the temporary lock expires."
- Fix: draw the missing 2FA strings.
- Note: metadata description used as sub ("Sign in to continue to your ChemistTasker workspace or return to the task that brought you here." — metadata-as-heading pattern). The "Who it���s for" display corruption seen in an early extraction was an artifact of the extraction rendering — raw bytes are correct curly ’ (`\xe2\x80\x99`); **not** a Figma defect.

### P32 — Register (FAIL)

**F-34 (Medium) — submit button wrong.**
- Figma: submit button "Create account" (16 px, white on-brand — confirmed in the unfiltered character dump; the header also has a "Create account" nav link, which is correct)
- Code (`register.tsx`): submit button `{loading ? <CircularProgress/> : "Register"}`
- Fix: "Register".

**F-35 (Medium) — "already have an account" link wrong.**
- Figma: "Already have an account?" + "Log in"
- Code: "Already have an account?" + link "Login"
- Fix: "Login" (no space, capital L, lowercase "ogin" as written in code).

**F-36 (Medium) — terms checkbox label wrong.**
- Figma: "I accept the Terms of Service and Privacy Policy."
- Code: label is `I agree to the{" "}` + linked "Terms of Service" + " and " + linked "Privacy Policy" (+ ".")
- Fix: "I agree to the Terms of Service and Privacy Policy."

- Other P32 notes: title "Create Account" ✓; metadata description used as sub ("Create a ChemistTasker account and choose the starting role that best matches how you use pharmacy work today." — metadata-as-heading pattern, from `app/(public)/register/page.tsx`); "Loading legal documents…" ✓; "On success you'll verify your email at /otp-verify." is a builder note (code routes to `/otp-verify` on success — correct as documentation); "Legal documents load from the API — shown as 'Loading legal documents…' while loading." is a builder note. Role-picker labels ("Choose your starting role", "Post shifts and manage your pharmacy", "Find locum shifts and manage availability", "Other staff", "Pharmacy assistants and technicians", "Explorer", "New to pharmacy — tell us about you") live in `SignupRolePicker` (shared-ui) — the picker file path was **not located** in the repo at tip, so the descriptions are **not verified against source** (roles OWNER/PHARMACIST/OTHER_STAFF/EXPLORER match the enum in `register.tsx`; EXPLORER additionally asks newcomer type + date of birth ✓). Flag for the fixer to verify the picker descriptions from the package source. Field labels "Email" / "Password" / "Confirm password" ✓; placeholders "Enter your email" / "Create a password" / "Repeat your password" are Figma placeholder text (no placeholder props in the MUI TextFields — code shows bare fields; treat as documentation, Low).

### P33 — Email OTP verify (PASS, lows)

- Verified verbatim (`OTPVerify.tsx`): "Email Verification", "Verification code", "Enter the code", "Verify", "Resend code", "Correct email", "Verification failed. Please check your code.", "A new code has been sent to the corrected email address."
- Metadata description used as sub ("Verify your email address to continue setting up your ChemistTasker account." — from `app/(public)/otp-verify/page.tsx`).
- Low: "Email from registration" is a placeholder description, not code copy (the field shows the registered email). "Error: 'Verification failed…' Resend has a cooldown. Status: 'A ne…" is a builder annotation combining code strings — fine as annotation.

### P34 — Mobile verify (PASS, lows)

- Verified verbatim (`MobileOTPVerify.tsx`): "Mobile Verification", "We sent a code to your mobile.", "Test mode: no SMS sent. Your code is {code}.", "Verify", "Resend code" (link; cooldown renders "Resend available in {n}s"), "Send Code" button exists in code.
- Metadata description used as sub ("Confirm your mobile number and identity details to continue your ChemistTasker setup." — from `app/(public)/mobile-verify/page.tsx`).
- Low: "Enter the code" — the OTP TextField has **no placeholder** in code (label "Verification code" only). Drop the placeholder or mark as documentation.
- Low: "Mobile number from your account" — code placeholder is "e.g., 041x xxx xxx". Fix to the code placeholder.
- Low: "Send Code" button is **not drawn** in Figma. Draw it.
- Low: "Request a new code / resend. Then an identity-details step (overseas-mobile skip rules app…" is a builder note (code navigates to `/dashboard/explorer/onboarding?step=identity` after verify). Fine as annotation.

### P35 — Mobile checkout return (PASS)

- All strings verified verbatim (`MobileCheckoutReturn.tsx`): "Returning to ChemistTasker", "We are trying to reopen the ChemistTasker app and return you to your workspace.", "Opening the app…", "If the app did not open, choose the next step below. Your checkout return details remain in the handoff link.", "Google Play", "App Store".

### P36 — Password reset request (PASS, lows)

- Verified verbatim (`PwdResetReq.tsx`): "Reset Your Password", "Send Reset Link", "If this email is registered, a reset link has been sent.", "Something went wrong. Please try again."
- Metadata description used as sub ("Request a secure password reset link for your ChemistTasker account." — from `app/(public)/password-reset/page.tsx`).
- Low: "Enter your email" — the Email TextField has **no placeholder** in code. Drop it or mark as documentation.
- Low: "Back to log in" — **not in code anywhere** (`PwdResetReq.tsx` ends after the form; `AuthLayout` renders title + children only, no back link). Invented by the builder. Delete it (or, if the design wants a back link, it must be added in code first).

### P38 — Terms of service (PASS)

- Verified: hero + shell title ("A shared understanding.", "The terms that guide your use of ChemistTasker.", "Terms of Service", "Loading document…"). Annotation lines ("Versioned legal document from the API (documentKey 'terms-of-service'…)", "The document body is served versioned from the API — it is not hard-coded…") are builder documentation, fine in SPEC frames.

### P45 — Membership apply (FAIL)

**F-37 (Medium) — pay note paraphrased.**
- Figma: "Pay is set by TFN (employee) or ABN (contractor) — your Payment Profile is the source of truth."
- Code (`MembershipApplyPage.tsx`): "Favourite-list membership does not set a standing pay rate or payment method. Your private ChemistTasker Payment Profile remains the source of truth for TFN vs ABN. Each accepted shift freezes the final rate and routes TFN work to payroll/timesheet processing or verified ABN work to invoicing."
- Fix: restore the full code sentence.

**F-38 (Medium) — subtitle invented.**
- Figma: "Apply to join this pharmacy as a team member."
- Code: no such string. Page title "Join This Pharmacy" ✓; DOB helper "Used to apply age-dependent Pharmacy Award rates correctly." ✓.
- Fix: delete the invented subtitle.
- Note: "VITE-ONLY — this page exists in the Vite app only…" is a builder flag, fine as annotation. Form field labels are hidden in Form/TextField instances and were not verifiable from metadata (character dump did not expose them) — **not verified, not passed**.

### P47 — Referee reject (FAIL)

**F-39 (Medium) — page title + decline-confirmation copy missing.**
- Verified verbatim: "Decline to provide a reference" ✓, "Open questionnaire instead" ✓ (both in `shared/referees/RefereeRequest.tsx` — resolved path `frontend_web/landing_next/shared/referees/RefereeRequest.tsx`; the `frontend_web/shared/...` path does **not** exist).
- Missing from Figma: page title "Reference request" (AuthLayout title in `RefereeRejectPage.tsx`), decline-confirmation copy "Confirm your decision", "Declining records that you will not provide this reference. The candidate will be notified.", "Confirm decline", "Keep reviewing", "Refresh request status", plus states "Checking the current account…", "No reference request selected. Open the link from your email or app notification.", "This reference link is invalid. Open the complete original link.", "Sign in with the account that received this reference request.", "Sign in to continue".
- Fix: draw the missing title, confirmation and state strings.

**F-40 (Medium) — sub-heading invented; candidate-notify paraphrased.**
- Figma: "Let the team know you cannot provide this reference." — invented sub-heading, not in code.
- Figma: "The candidate can see whether the reference was confirmed or rejected — no reason is shown." — paraphrase of the code sentence "The candidate will be notified." (inside "Declining records that you will not provide this reference. The candidate will be notified.").
- Fix: delete the invented sub-heading; use the code sentence.
- Note: "Header on referee routes collapses to 'Need help?' only." annotation ✓ per manifest.

## Cross-screen repeats (fix once, everywhere)

1. **"Submit for review" → "Publish listing"** — appears on P09 (wizard step 8) **and** P10 (lifecycle actions). Both are wrong; the code string is "Publish listing" in both components. This is the single most repeated error in the batch.
2. **"Clinical & CPD learning" topic chip missing** — P25 and P27 (same `listing.tsx` component, both kinds).
3. **Metadata description as visible subtitle** — P04, P05, P31, P32, P33, P34, P36 (and P45-adjacent). Consistent with how the builder worked; not failed, but the design should decide whether meta descriptions are UI copy.
4. **"Sign in to …" gating lines** — several screens paraphrase the code's signed-out copy (P09, P10, P31, P32). The code's exact gating strings are listed per finding above.
5. **Builder paraphrases of code sentences** — the dominant failure mode in this batch (P01, P02, P09, P10, P16, P17, P19, P20, P30, P45, P47). The humanizer rule applied: restore the code string verbatim; do not write a "better" version.

## What was NOT checked (for the fixer / next reviewer)

- P37, P39–P44, P46, P48, P49 — no Figma text retrieved (rate limit). Re-run in a quiet window after the daily quota resets.
- P14 States lines 51:586/51:587 — characters not read back (rate limit). One `get_design_context` call on P14 (35:261) will settle it.
- P31 2FA method copy ("Enter the code from your email, authenticator app or backup code." / "Email/Authenticator/Backup code") — not located in `login.tsx` in the read; verify against the 2FA block before drawing.
- P32 role-picker descriptions — `SignupRolePicker` file path not located at tip; verify from the shared-ui package source.
- P45 form field labels — hidden in Form/TextField instances; not verifiable from metadata. Needs a character dump or design-context read.
- P03 talent-card names/skills and P26/P28 article bodies — dynamic/sample data, judged on template copy only.
- P16 tabs — whether the v2 ethical workspace renders tabs could not be confirmed from `ethical.tsx`.
- Screenshots were not used: text was unclear nowhere that the dumps did not resolve, and the rate limit made screenshot calls unaffordable. The known screenshot caveat stands (plain text renders black-on-black in screenshots on the Dashboard+Mobile file; the Public file is not affected by the black-fill defect).

## Sources consulted

- `~/workspace/chemisttasker-figma-build/full-pass/delta-567ff208.md` §3.6/§4; `full-pass/tip-update-p14-m47.md`; `NOTES-for-review.md` §2/§5; `manifest-public.md`; `state-wave3.json` (P01–P49 node IDs).
- Figma: `get_metadata` XML for P01–P09, P11, P13–P16, P19–P25, P27, P31, P38, P45, P47 (`/tmp/pub-meta/*.xml`); character dumps for P01–P36, P38, P45, P47 (`/tmp/pub-meta/dump-texts.txt`, from `/tmp/dump-b*.json`, `/tmp/dump-bx*.json`).
- Code at `567ff2081726161590b4cc8e980d64bd5a6a3992` via GitHub `get_file_contents` (files saved in `/tmp/*.tsx|*.ts` for this review, including `p14-code.tsx`, `add-item-wizard.tsx`, `ethical.tsx`, `listing.tsx`, `hubs-page.tsx`, `calculator.tsx`, `regimens.ts`, `medicines.ts`, `register.tsx`, `login.tsx`, `OTPVerify.tsx`, `MobileOTPVerify.tsx`, `MobileCheckoutReturn.tsx`, `PwdResetReq.tsx`, `AuthLayout.tsx`, and the `(public)` page wrappers for login/register/otp-verify/mobile-verify/password-reset).
