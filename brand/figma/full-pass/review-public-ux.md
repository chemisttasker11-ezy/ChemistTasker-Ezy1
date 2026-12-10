# Per-page UX review — PUBLIC batch (P01–P49)

- **File:** Public `vEWO5rnUbT3nrjBQsH99TY`, page "01 — Public screens" (16:2)
- **Branch tip reviewed:** `567ff208` (PR #283, branch `phase3/acceptance-20261202`)
- **Reviewer role:** Step 2 per-page UX review — read-only in Figma, no edits made
- **Method:** `get_metadata` (page structure) + read-only `use_figma` text/structure dumps per screen
  (copy, font sizes, fill colours/variables, section structure) + `manifest-public.md` as secondary
  evidence for screens whose live dump could not be obtained. `get_screenshot` was attempted for P14
  but blocked by the Figma MCP Education-plan rate limit (see below) — no screenshot was obtained in
  this pass. Contrast ratios computed from the resolved token colours
  (WCAG 2.1: AA normal text ≥ 4.5:1, AA large text ≥ 3:1).
- **Live verification:** NOT done — no live render available (deploy limited); review is from-code, as
  instructed. Anything marked "verify live" needs the staging deploy.
- **Scope note:** per `full-pass/delta-567ff208.md` §4, the only public screen changed at the tip is **P14**
  (Report listing + "No photo available"). P01–P13, P15–P49 are unchanged since the #283 build.

## Rate-limit evidence note (read first)

The Figma MCP Education plan rate-limited this review repeatedly: after a 180 s pause exactly one
further call succeeded, then the limit hit again; after a second 300 s pause the limit was **still** in
force at 03:02 UTC (a `get_screenshot` for P14 returned the rate-limit paywall). Per the task
instruction the limit was not hammered — no further Figma calls were made after that point. The limit
appears to be a longer window and/or shared quota on the `asy019@mhs.uwks.ac.id` Education account
(other agents have used the same account heavily today). Consequence for evidence levels below:

- **Text dumps obtained live (36 screens):** P01, P02, P03, P04, P05, P06, P07, P08, P09, P10, P11, P12,
  P13, P14, P15, P16, P17, P18, P19, P20, P21, P22, P23, P24, P25, P26, P27, P28, P29, P30, P31, P32,
  P33, P34, P35, P36.
- **No live dump — judged from `manifest-public.md` (verified against code at the #281 head) + state record:**
  P37, P38, P39, P40, P41, P42, P43, P44, P45, P46, P47, P48, P49. These screens are unchanged at the tip
  per the delta, so the manifest remains a valid secondary source; their verdicts carry evidence level **M**
  (manifest) rather than **L** (live dump) or **S** (screenshot).
- **Screenshots:** **none obtained in this pass.** Every `get_screenshot` attempt after the initial
  metadata read hit the rate limit (see above). Every verdict therefore rests on the live text/structure
  dump (copy, font sizes, colours, structure) or, for P37–P49, on the manifest — **not** on a visual
  pass. No verdict was contradicted by any visual evidence available to this reviewer. The one exception
  is P14: the tip-update builder viewed a P14 screenshot after the edit and recorded that the section
  "renders correctly — both secondary buttons, label, empty textarea, no clipping or overlap"
  (`tip-update-p14-m47.md`); that is secondary visual evidence, cited in F-11, not a screenshot taken
  in this pass. Visual checks for overlap/clipping on all other screens remain open and should be done
  when the Figma quota clears — the builders' "screenshot-verified" status at build time is the only
  visual evidence for those screens.

Evidence levels: **S** = screenshot viewed · **L** = live text/structure dump · **M** = manifest/secondary only.

## 1. Per-screen verdicts

| Screen | Route | Verdict | Evidence | Findings (summary) |
|---|---|---|---|---|
| P01 — Home | `/` | PASS | L | Clear hero + dual CTA + persona chips + board showcase + features + FAQ + final CTA. See F-01, F-02. |
| P02 — Shifts board | `/shifts/public-board` | PASS | L | Filters, 1 shift card, count, apply gate. No empty state drawn — F-03. |
| P03 — Talent board | `/talent/public-board` | PASS | L | 4 sample profiles, gated availability, saved-cards note. No search/filter controls — F-04. Sample names — F-05 (known). |
| P04 — Shared shift | `/shifts/link` | PASS | L | Closed + unavailable-link states documented with retry path. |
| P05 — Organisation profile | `/organization/:slug` | PASS | L | Loading skeletons + not-found state documented. Cover + CTAs diverge from code — F-23 (Medium). Cover contrast to confirm — F-06. |
| P06 — Pricing | `/pricing` | PASS | L | Three plans, per-day fee schedule, cancellation panel (20%/10%). Copy clear. |
| P07 — Organisation pricing | `/pricing/organization` | PASS | L | Enquiry form complete. No success/error state drawn — F-07. |
| P08 — Marketplace | `/marketplace` | PASS | L | Categories, search, trust, ethical strip. "Helper text" placeholder label — F-08. |
| P09 — Add marketplace item | `/marketplace/new` | PASS | L | 8-step wizard fully stepped out, signed-out state, end states, photo limits. No per-step validation copy — F-09. |
| P10 — My marketplace listings | `/marketplace/mine` | PASS | L | Empty state + sample row + signed-out state. "Current circle" jargon — F-10. |
| P11 — My marketplace exchanges | `/marketplace/exchanges` | PASS | L | Empty state + sample proposal + Accept/Decline + delivery-confirmation note. |
| P12 — Internal transfers | `/marketplace/transfers` | PASS | L | Empty + loading + propose form + signed-out/unavailable states. |
| P13 — Catalogue suggestions | `/marketplace/catalogue` | PASS | L | Full form, permission checkbox, success + unavailable states. |
| P14 — Marketplace listing detail | `/marketplace/items/:id/:slug` | PASS | L | **Tip change verified:** Report listing section + all 6 error strings + success + sending state + "No photo available" present verbatim. Builder's post-edit screenshot (secondary evidence) showed it rendering cleanly. See F-11, F-12, F-13. |
| P15 — Private ethical exchange | `/marketplace/medicines` | PASS | L | Hero + 3 access steps + both CTAs. White-on-navy passes (16.12:1). |
| P16 — Ethical marketplace | `/marketplace/ethical` | PASS | L | Overview + "No private listings in your current circle" empty state. |
| P17 — Ethical access | `/marketplace/ethical/access` | PASS | L | Form + success + admitted state. No error state drawn — F-14. |
| P18 — Ethical inventory | `/marketplace/ethical/inventory` | PASS | L | Lot row + Reserve. No explicit zero-lots empty state — F-15. |
| P19 — Ethical my listings | `/marketplace/ethical/listings` | PASS | L | Descriptive text only; no explicit empty state — F-15. |
| P20 — Ethical new listing | `/marketplace/ethical/listings/new` | PASS | L | Form complete. No error/success states drawn — F-16. |
| P21 — Ethical transfers | `/marketplace/ethical/transfers` | PASS | L | Full state machine documented; all 5 actions shown at once (schematic). |
| P22 — Community hubs | `/hubs` | PASS | L | 6 hub cards + read-open notice. |
| P23 — Hub detail | `/hubs/:hub` | PASS | L | Composer + 15 MB error + poll + empty state + pagination + unauthorised-redirect note. |
| P24 — Hub post | `/hubs/posts/:id` | PASS | L | Report form (500-char max), delete confirmation, comments, unavailable title. |
| P25 — Blog | `/blog` | PASS | L | Search + topics + empty state. |
| P26 — Blog article | `/blog/:slug` | PASS | L | Back link, not-found state, comments-via-hubs note. |
| P27 — News | `/news` | PASS | L | Same template as P25; search + topics + empty state. |
| P28 — News article | `/news/:slug` | PASS | L | Same template as P26; not-found state. |
| P29 — Learning | `/learning` | PASS | L | Role pathways + empty + error state. |
| P30 — Paediatric calculator | `/calculator` | PASS | L | Validation-pending banner, sources, scope/limits, privacy note. Strongest clinical screen. |
| P31 — Login | `/login` | PASS | L | Login + 2FA + empty-field, expired-code, unverified-email states. |
| P32 — Register | `/register` | PASS | L | Role picker + Explorer DOB note + legal loading state + success route. No password guidance — F-17. |
| P33 — Email OTP verify | `/otp-verify` | PASS | L | Error + resend cooldown + "Correct email". |
| P34 — Mobile verify | `/mobile-verify` | PASS | L | Resend + identity-step note + test-mode note. |
| P35 — Mobile checkout return | `/mobile-checkout-return` | PASS | L | Opening state + Google Play / App Store fallbacks. |
| P36 — Password reset request | `/password-reset` | PASS | L | Non-committal success (good), error, back-to-login. |
| P37 — Set new password | `/reset-password/:uid/:token` | PASS | M | Password-match error documented in manifest; show/hide fields. Dump not obtained (rate limit). |
| P38 — Terms of service | `/terms-of-service` | PASS | M | Hero + versioned legal shell + "Loading document…" state. Dump not obtained. |
| P39 — Privacy policy | `/privacy-policy` | PASS | M | Hero + legal shell + information-visibility explainer. Dump not obtained. |
| P40 — Account deletion | `/account-deletion` | PASS | M | Pause-vs-delete explainer, query-param states. Dump not obtained. |
| P41 — Contact | `/contact` | PASS | M | Form + access-request variant + draft-kept notice + Retry. Dump not obtained. |
| P42 — Publishing workspace | `/content` | PASS | M | No-access state + tabs + editor states + empty state. Dump not obtained. |
| P43 — Accept invite | `/content/invite/:token` | PASS | M | 7-day expiry + signed-in-as line + done state. Dump not obtained. |
| P44 — Share QR | `/share/:code` | PASS | M | QR + copy link + invalid state + disclaimer. Route-label mismatch is a known item (F-18). Dump not obtained. |
| P45 — Membership apply | `/membership/apply` | PASS | M | "Join This Pharmacy" + pay note + DOB helper. Route-label mismatch is a known item (F-18). Dump not obtained. |
| P46 — Referee questionnaire | `/referee/:token` | PASS | M | Token-gated form; header collapses to "Need help?". Route-label mismatch is a known item (F-18). Dump not obtained. |
| P47 — Referee reject | `/referee/:token/decline` | PASS | M | Decline/manage actions; collapsed header. Route-label mismatch is a known item (F-18). Dump not obtained. |
| P48 — Dashboard gate | `/dashboard` | PASS | M | Loading / unavailable / access-unavailable states; minimal gate frame. Dump not obtained. |
| P49 — 404 | `*` | PASS | M | "This page isn't here." + Back to home + Find shifts; no header/footer chrome in code. Dump not obtained. |

**Counts: 49 PASS, 0 FAIL.**

## 2. Findings list

Severity: **High** = blocks a first-time visitor from completing the screen's job · **Medium** = likely
confusion or a missing state that matters · **Low** = polish / consistency / nice-to-have · **Known** =
already recorded in `NOTES-for-review.md`, carried, not re-decided here.

### F-01 — P01 hero/community photos are tint panels with captions (Known)
- **Severity:** Known (NOTES §2). **Evidence:** live dump — "Photo: pharmacy professional in a bright
  community pharmacy" (13px secondary caption) in the hero visual; community section likewise.
- Real repo photos (`pharmacist-priya.jpg`, `pharmacist-mina.jpg`, `pharmacist-rahul.jpg`,
  `personas/pharmacy-team.png`) still to be uploaded where the screen uses them. A first-time visitor sees
  a labelled tint panel, not a photo. Does not fail the screen — the layout, copy and CTAs are all clear —
  but it is the single most visible "unfinished" element on the home page.

### F-02 — P01 header buttons are 32px tall (Low)
- **Severity:** Low. **Evidence:** live metadata — header `Button/Ghost` and `Button/Primary` instances are
  160×32; hero buttons are 160×48. Manifest quotes `MuiButton` min-height 44 in the public theme.
- 32px still passes the WCAG 2.2 AA 24px minimum target size, and the header is a secondary action row,
  so this is a fidelity note (header buttons smaller than the theme minimum), not a usability failure.
  Verify against the live header before changing.

### F-03 — P02 public shifts board has no empty state drawn (Medium)
- **Severity:** Medium. **Evidence:** live dump — the board shows exactly 1 shift ("Showing 1–1 of 1") and
  the "Browse first. Apply when ready." panel; no "no shifts match" copy exists anywhere on the frame.
  The manifest lists pagination but no empty copy either.
- The board is nearly empty in real life (the alignment synthesis notes the live problem is that the boards
  are nearly empty, not that they fail to load). A first-time visitor arriving when zero shifts are live
  gets no drawn state. Code check (repo at 59685a8d, unchanged for this screen at the tip): the page
  renders the shared `ShiftsBoard` component, whose empty copy comes from its `emptyState` prop — the
  Figma frame simply never drew that state. Fixer: add the code's empty state (verify copy in the
  `ShiftsBoard` empty-state prop for the public presentation) — do not invent copy.


### F-04 — P03 talent board has no search/filter controls (Medium)
- **Severity:** Medium. **Evidence:** live dump — P03 sections are Hero / Connect panel / Talent grid /
  Gated availability; no search input, profession/location/availability filter, or sort control appears,
  while P02 has a full filter bar (search, location, date, role, employment type, minimum rate, next-24h).
- With only 4 sample cards this is fine today, but as the board grows a visitor cannot narrow it. Code
  check (repo at 59685a8d, screen unchanged at the tip): `PublicTalentBoardPage.tsx` contains no search,
  filter or sort control — the only "filter" mention is the signed-in "saved cards filter". So this is a
  **product gap in the code, not a Figma omission**: the Figma frame is faithful. Raise with Eslam as a
  product decision (add board filters) rather than a fixer task.

### F-05 — P03 sample profile names are placeholder identities (Known)
- **Severity:** Known (NOTES §2). **Evidence:** live dump — "Sara Ahmed", "Mina", "Rahul", "Priya", each
  "Pharmacist · AHPRA verified". Flagged until live data is captured; do not invent identities. Sara Ahmed
  is the code's sample profile. Not a UX fail.

### F-06 — P05 organisation cover: confirm the subtitle does not sit on the violet cover (Low)
- **Severity:** Low. **Evidence:** live dump — cover background is `color/tone/violet-bg` (#e3def4);
  secondary text #5e6b8d on #e3def4 computes to **4.04:1**, below AA normal 4.5:1 (passes AA large 3:1).
  The muted cover caption computes 5.0:1 ✓ and the 36px org name 13.87:1 ✓.
- The dump cannot prove whether the 15px secondary subtitle ("Explore a public pharmacy organisation
  profile…") sits on the violet cover or in the white body. If it sits on the cover, that one line fails
  AA normal text. Screenshot not obtained (rate limit) — fixer to confirm visually; if confirmed, move the
  subtitle into the body or darken it to primary.

### F-07 — P07 organisation-pricing enquiry has no success/error state drawn (Low)
- **Severity:** Low. **Evidence:** live dump — form fields + "Send enquiry" + pre-fill note only; no
  success or error copy on the frame.
- A visitor who submits gets no drawn confirmation. Check the code for the success/error strings and add
  them as a States line (same convention as P13/P14).

### F-08 — P08 search has a "Helper text" placeholder label (Low)
- **Severity:** Low. **Evidence:** live dump — under the "Search listings…" input: "Helper text" (12px muted).
  That is a builder placeholder, not real helper copy.
- Either write the real helper (e.g. what the search covers) or remove the line. Same pattern appears on
  other screens as empty 12px muted text nodes under inputs (P31/P32/P33/P34/P36/P13/P17/P20) — those read
  as empty helper slots; harmless visually but worth a sweep.

### F-09 — P09 wizard has no per-step validation copy drawn (Low)
- **Severity:** Low. **Evidence:** live dump — all 8 steps, stepper, signed-out state and end states are
  drawn; no "required field" / invalid-input copy appears on any step.
- The wizard is otherwise the clearest multi-step flow in the batch. Add the code's step-validation
  strings as a States line if they exist in `add-item-wizard.tsx`.

### F-10 — P10 "Current circle / Maximum" line is jargon-heavy (Low)
- **Severity:** Low. **Evidence:** live dump — "Current circle: your pharmacy · Maximum: platform.
  Pharmacy-owned published listings can w…" (14px secondary, truncated in dump).
- "Circle" and "widening" are platform-internal terms; a first-time seller has to infer them. Copy
  suggestion for the fixer (does not change facts): "Visible to: your pharmacy · Can widen to: platform".
  Product-copy decision, not a fail.

### F-11 — P14 tip change: Report listing section is present and correct (tip verification)
- **Severity:** — (verification, not a defect). **Evidence:** live dump at tip — frame now 1440×1609
  (was 1440×1129); "Report listing" secondary button + "Why are you reporting this listing?" label +
  textarea + "Submit report" button inside "Listing details" directly after the enquiry CTA, matching
  the code order (report renders after `MarketplaceEnquiry`). States frame carries verbatim: "No photo
  available", "Report submitted. Reference: {reference}", all six error strings, and "Sending report…".
- Matches `tip-update-p14-m47.md` exactly. **PASS.** Secondary visual evidence: the tip-update builder
  viewed a P14 screenshot after the edit and recorded clean rendering (both secondary buttons, label,
  empty textarea, no clipping or overlap, States lines legible). This reviewer could not re-take that
  screenshot (rate limit, see header) — re-verify visually when the quota clears.

### F-12 — P14 report form is drawn expanded next to its trigger (Low)
- **Severity:** Low. **Evidence:** live dump — the section contains both the "Report listing" button and
  the open form (label + textarea + submit) at once. In code the button opens the form.
- This follows the file's documented-states convention (all states drawn on one frame), so it is not an
  error; but a reader of the frame alone can misread the form as always-open. Acceptable as-is; if the
  fixer wants zero ambiguity, add a small "Closed state — button only / Open state — form" caption in the
  States frame.

### F-13 — P14 textarea is a manual rectangle, not the Form/TextArea component (Low / build note)
- **Severity:** Low. **Evidence:** `tip-update-p14-m47.md` — deliberate: the `Form/TextArea` component
  carries fixed "Notes" label and "0 / 500" counter copy, wrong for a 2,000-max report form with no
  counter. The manual rectangle is the right call.
- Visual check (does the manual textarea look like the other form fields?) needs the P14 screenshot,
  which the rate limit blocked — see §3. The builder's post-edit screenshot (secondary evidence) showed
  the section rendering cleanly with no clipping or overlap. Also note the gallery has no drawn "No photo available" state
  in place: the copy lives only in the States frame, per the build doc (the old "Image awaiting approval"
  copy had no node in Figma). Consistent with the file's states convention; acceptable.

### F-14 — P17 ethical access form has no error state drawn (Low)
- **Severity:** Low. **Evidence:** live dump — form + "Application submitted for private review." success
  + "Private access admitted." state; no invalid-input or submission-error copy.
- Same pattern as F-07. Add the code's error strings as a States line.

### F-15 — P18/P19 ethical screens have no explicit empty state (Low)
- **Severity:** Low. **Evidence:** live dump — P18: "Lot rows appear here with intact-pack quantities…"
  (descriptive, not an empty state); P19: "Your ethical listings appear here" + "Each listing shows its
  status…" (descriptive). P16, by contrast, has a proper empty state ("No private listings in your
  current circle.").
- Descriptive "rows appear here" text does not tell a visitor with zero lots/listings what to do next.
  Add the code's zero-state copy (or a "New ethical listing" CTA on P19's empty state, which already has
  the button in the populated view).

### F-16 — P20 ethical new-listing form has no error/success states drawn (Low)
- **Severity:** Low. **Evidence:** live dump — form + "Settlement is external…" note; no success or
  error copy. Same pattern as F-07/F-14.

### F-17 — P32 register has no password guidance drawn (Low)
- **Severity:** Low. **Evidence:** live dump — password + confirm-password fields with placeholders only;
  no strength meter, no requirements line, no mismatch error copy on the frame.
- First-time registrants get no feedback until submission fails. Check the code for password rules /
  mismatch copy and draw them (P37 already documents "Passwords do not match" for the reset flow).

### F-18 — Route-label mismatches P44–P47 (Known)
- **Severity:** Known (NOTES §5). **Evidence:** manifest + NOTES — P44 frame says `/share/:code`, code is
  `/share/qr`; P45 omits `:token`; P46 `/referee/:token` vs `/referee/questionnaire/:token`; P47
  `/referee/:token/decline` vs `/onboarding/referee-reject/:token`. Labelling only, not missing screens.
  Record only; fix or note in the pass.

### F-19 — Global: "Resources" nav item shows no dropdown (Low)
- **Severity:** Low. **Evidence:** live dump, every screen — header nav is five plain text items; the
  manifest states Resources is a dropdown (Find shifts, Find talent, Marketplace, Add marketplace item,
  Community, Learning, Blog, News, Calculator, Organisation plans, Contact).
- A first-time visitor cannot discover those eleven destinations from the header frame. The Figma header
  is a static mirror, so this is inherent to the format; note it only. (The footer does expose Find a
  Shift / Find Talent / Pricing / Organisations as links.)

### F-20 — Global: focus states are not drawn (Known)
- **Severity:** Known (NOTES §2). **Evidence:** no focus ring on any dumped screen; focus blue #0266B3
  has no Figma variable. Keyboard/focus visibility cannot be verified from these frames. Carried item;
  needs a product decision on how focus is represented in the mirror.

### F-21 — Global: dark-mode check still open (Known)
- **Severity:** Known (NOTES §2). No non-mutating verification method found yet (switching variable modes
  would mutate the file). All verdicts are light-mode only.

### F-22 — Global: contrast audit of the token palette (verification)
- **Severity:** — (verification). **Evidence:** computed WCAG ratios from the resolved token colours in
  the live dumps:
  - Primary #06123a on white 18.18:1 ✓ · on subtle #f7f8fc 17.13:1 ✓
  - Secondary #5e6b8d on white 5.30:1 ✓ · on subtle 4.99:1 ✓ · **on violet-bg #e3def4 4.04:1 ✗** (see F-06)
  - Muted #525d7a on white 6.55:1 ✓ · on subtle 6.17:1 ✓ · on violet-bg 5.00:1 ✓
  - Violet #421cad on white 10.49:1 ✓ · on subtle 9.89:1 ✓ · on violet-bg 8.01:1 ✓
  - Navy #021f4c on white 16.12:1 ✓ · white on navy 16.12:1 ✓ · white on violet 10.49:1 ✓
  - Success #117a50 on white 5.35:1 ✓ · white on magenta #CD06BA 4.85:1 ✓
  - Cyan #01c2d9 on navy 7.46:1 ✓ (P01 Final CTA eyebrow) · **cyan on white 2.16:1 ✗ — not used on any
    dumped screen** (verify in screenshots; if any cyan-on-white text appears, it fails)
  - Violet/400 #997ae0 on white 3.38:1 — fails body text, known: fills/borders only (NOTES §2 / MEMORY).
- No other contrast failure found in the dumped copy. All 12.5px eyebrows are violet/cyan-on-navy/white
  and pass at their size (12.5px bold-ish eyebrow text still needs 4.5:1 as normal text; violet 10.49 ✓,
  cyan-on-navy 7.46 ✓, white-on-navy 16.12 ✓).

### F-23 — P05 cover treatment and CTAs diverge from code (Medium)
- **Severity:** Medium. **Evidence:** live dump vs code (`frontend_web/landing_next/migrated/pages/
  PublicOrganizationPage.tsx`, repo at 59685a8d — screen unchanged at the tip):
  - **Cover:** code renders a dark hero — photo under a navy→violet gradient (or a dark navy→violet→
    magenta gradient fallback) with **white** org name, white 82% subtitle and white buttons. Figma
    renders a light `color/tone/violet-bg` (#e3def4) panel with dark text. The Figma cover is a different,
    weaker treatment: it cannot carry a real cover photo the way the code's hero does, and it inverts the
    page's visual hierarchy.
  - **Subtitle:** Figma uses the page's **meta description** ("Explore a public pharmacy organisation
    profile and its ChemistTasker opportunities.") — the on-page subtitle in code is "Explore this
    organisation and move directly to the public pharmacy opportunities it has chosen to publish."
  - **CTAs:** Figma shows "Explore shifts" + "Explore talent". Code shows "View this organisation's
    shifts" + "Join ChemistTasker" (logged out) / "Open my dashboard" (signed in), plus "Browse matching
    public shifts" on the Looking-for-work card. "Explore talent" does not exist on this page in code —
    it sends a visitor to the wrong job (talent discovery from an organisation profile that is about
    that organisation's shifts).
- The screen still passes — a visitor can understand the org and reach its shifts — but the fixer should
  rework the cover to the code's dark hero (white text), restore the on-page subtitle, and replace the
  CTAs with the code's labels. Check the Vite original too before rebuilding; neither code version
  matches the Figma frame as drawn.

## 3. Screenshots

**None taken in this pass — Figma MCP Education-plan rate limit.** Timeline:

- Initial reads succeeded (`get_metadata` page 16:2; `use_figma` text dumps for 36 screens across
  ~10 calls; `figma status` / `list-tools`).
- Limit first hit during the P09/P15 dump batch; a 180 s pause allowed exactly one further call
  (P09 + P15 dumps), then the limit hit again on the next call.
- A 300 s pause followed; a `get_screenshot` for P14 (node 35:261, the priority screen) at 03:02 UTC
  still returned the rate-limit paywall. No further Figma calls were made, per the task instruction
  (pause and retry once, never hammer).
- One caution for whoever re-runs this: the `get_screenshot` error response contains a Figma upgrade
  URL that a naive downloader would save as a PNG — validate downloaded bytes before treating them as
  a screenshot (a paywall HTML page was caught and deleted during this pass).

**What to screenshot when the quota clears (priority order):** P14 (tip change — re-verify the report
section + textarea parity, F-13) → P05 (cover vs violet-bg contrast, F-06; cover treatment, F-23) →
P01 (hero/community photo panels, F-01) → P02 (empty state absent, F-03) → P31/P32 (auth) → P06
(pricing) → P30 (calculator) → P37–P49 (no live dump obtained for these) → remaining screens.

## 4. What was NOT verified

- **Live renders:** all 49 screens are from-code, not live renders (deploy limited). Live verification
  pending the shared-account Hostinger deploy.
- **P37–P49 live dumps:** blocked by the Figma MCP Education-plan rate limit; judged from
  `manifest-public.md` (code-verified at the #281 head) — the tip delta confirms none of them changed at
  `567ff208`, so the manifest remains valid for them, but a live dump + screenshot should still be taken
  when the limit clears.
- **Screenshots / visual layout (overlap, clipping, rendered states):** none taken in this pass —
  Figma MCP rate limit (see §3). The text dumps prove copy, sizes, colours and structure, but cannot
  prove absence of overlap or clipping. The builders' "screenshot-verified" status at build time is the
  only visual evidence for those screens; re-screenshot per §3 when the quota clears.
- **Contrast of cyan-on-white:** no such pairing appears in any dump; confirm in screenshots.
- **P05 subtitle placement vs the violet cover:** see F-06.
- **P14 textarea visual parity with other form fields:** see F-13.
- **Contradictions / P10:** unchanged at the tip per the delta; recorded only, not changed (per task).
  None of the five v2-trace contradictions or P10 touches a public screen's UX except GM-16-W02
  (seats on mobile — website-only decision; no public screen shows seats).

## 5. Handoff to fixers (prioritised)

1. **F-03 (Medium):** draw P02's empty state from the shared `ShiftsBoard` empty-state prop (public presentation).
2. **F-23 (Medium):** rework P05 cover to the code's dark hero (white text), restore the on-page subtitle,
   replace "Explore shifts"/"Explore talent" with the code's CTAs.
3. **F-04 (Medium, product decision for Eslam):** talent board has no filters in code — decide whether to
   add them; no Figma fix until decided.
3. **F-06 (Low, verify first):** confirm P05 subtitle placement in the P05 screenshot; fix only if it
   sits on the violet cover.
4. **F-07/F-14/F-16 (Low):** add success/error States lines to P07, P17, P20 from code copy.
5. **F-15 (Low):** add explicit zero-states to P18/P19.
6. **F-08 (Low):** replace "Helper text" on P08 (and sweep the empty 12px muted helper slots on
   P31/P32/P33/P34/P36/P13/P17/P20) with real helper copy or remove.
7. **F-09/F-17 (Low):** add step-validation copy to P09 and password guidance/mismatch copy to P32.
8. **F-10 (Low):** reword P10 "Current circle" line in plain language (copy decision).
9. **F-12 (Low, optional):** add a closed/open caption to the P14 report section.
10. **F-18/F-20/F-21/F-01/F-05 (Known):** carried items — no action in this pass beyond what NOTES
    already records.
