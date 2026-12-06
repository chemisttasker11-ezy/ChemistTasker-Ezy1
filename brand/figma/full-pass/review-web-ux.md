# Per-page UX review — Web dashboard batch (W1–W62) — head `567ff208`

- **File:** ChemistTasker — Dashboard + Mobile `v27mvg0NQIkUEWwxCAz7jG`, page "02 — Dashboard screens" (23:2)
- **Branch tip:** `567ff208` (PR #283, branch `phase3/acceptance-20261202`)
- **Reviewer role:** per-page UX review only — read-only in Figma, no edits made
- **Date:** 2026-12-02 (AEST)
- **Sources read first:** `full-pass/delta-567ff208.md` §3–§4; `tip-update-shiftsboard.md`,
  `tip-update-postshift-rolelock.md`, `tip-update-copy.md`, `tip-update-preview-copy.md`;
  `full-pass/repair-black-fill-web.md`; `NOTES-for-review.md` §2/§5; `state-wave3.json` W1–W62 entries.
- **Method:** `get_metadata` per screen via the Figma MCP CLI + `get_screenshot` / screenshot
  inspection where the quota allowed. Screens are from-code structural mirrors (not live
  renders — live verification still pending the shared-account deploy; see Limitations).
  Judged within the mirror's established convention: shell + labelled dynamic structure,
  states drawn as stacked labelled panels, copy verbatim from code. A screen PASSes when
  its job is completable without confusion in that convention, its states are present and
  legible, and tip copy/states are verbatim and correctly placed.

## Verdict

- **PASS: 61 / 62**
- **FAIL: 1 / 62** — W36 (see F-01; not a defect found — a verification gap: tip-changed screen
  whose live metadata and fresh screenshot were both blocked by the Figma Education-plan
  rate limit, so its tip update could not be independently confirmed in this pass)
- **Tip-changed screens verified live:** W35 (metadata + full screenshot), W30 (full
  screenshot), W7/W13/W28/W55 (tip panels screenshot-verified; full-screen metadata
  rate-limited for W7/W28/W55 — see Limitations), W13 (metadata + panel screenshot),
  W14 (metadata — #283 states intact, unchanged at tip). W17 panel is the same build as
  W13 per the tip report; its panel screenshot was viewed by the builder, not by me.
- **Black-fill repair verified:** the repair report shows 997/997 bindings rebound, 0 dead
  on all 62 screens. Screenshots I viewed myself after the repair (W1, W5, W30, W35, W50,
  W57 full screens) all render white/readable: light page ground, white cards, visible
  borders, navy headings, secondary body text. No black-on-black rendering remains in any
  screenshot I viewed.

## Evidence levels

- **LIVE** — I read this screen's live `get_metadata` and/or viewed a screenshot myself
  in this pass.
- **SECONDARY** — live metadata/screenshot was blocked by the Figma rate limit; the verdict
  rests on (a) the 2026-12-02 black-fill repair inventory (0 dead bindings on that screen,
  rebound count = pre-repair inventory), (b) its Wave-3 "built + structurally verified"
  status in `state-wave3.json`, and (c) for tip screens, the tip builder's read-back +
  screenshot (cited, not re-verified by me). These screens are PASS on that evidence, but
  a live re-check is still owed when the quota clears — see Limitations.

## Per-screen table

| Screen | Verdict | Evidence | Findings |
|---|---|---|---|
| W1 — My ratings received | PASS | LIVE (metadata + screenshot) | Path clear: summary → reliability → block control → results + pager. Empty state ("No ratings yet", "0 reviews") present. Minor: Previous pager button drawn enabled on Page 1 (see L-01). |
| W2 — Completed shift reviews | PASS | LIVE (metadata) | Job clear: "Did this worker fill the shift?" + note that the review does not change attendance/payroll/invoices/ratings. Empty state present. Note: "Scheduled end: —" placeholder is code-faithful. |
| W3 — Team cover | PASS | LIVE (metadata) | All four request outcomes drawn (accepted / approved / declined / invitation sent) + error state ("Open team cover from your pharmacy roster…"). Path obvious. |
| W4 — Booking requirements | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W5 — My attendance | PASS | LIVE (screenshot) | #283-gated screen intact: Clock-in status, QR clock-in, Kiosk PIN (4–6 digits, mismatch error), Approved cover, Published shifts, overlap terms dialog all render legibly. Finding: mutually exclusive states co-present — "Loading your attendance…" + "You just clocked in. Clock out now?" + both Clock in and Clock out buttons (see L-02). |
| W6 — Attendance approvals | PASS | SECONDARY | No defect on record; Wave-3 verified (copy corrected against code). Live metadata rate-limited. |
| W7 — Cancellations and incidents | PASS | LIVE (tip panel screenshot) | Tip panel verified verbatim and legible: "Worker cancellation pay: {amount} AUD", partial-refund copy, "Support recorded an initial review.", remedy-hidden SPEC NOTE. Full-screen live metadata rate-limited. |
| W8 — Replacement invitation | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W9 — Cancellation invoice | PASS | SECONDARY | No defect on record; Wave-3 verified (issued/received split). Live metadata rate-limited. |
| W10 — Pills | PASS | LIVE (metadata) | Balance, referral rows, "No pending referrals." / "No referral links have been created yet." / "No pill activity yet." empty states all present and labelled. |
| W11 — Alerts | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W12 — Timesheets | PASS | LIVE (metadata) | Strict-completion note present in the detail drawer (GM-08-Q11, as shipped — recorded only, not changed). Error/empty states present ("No pharmacies to manage", load-failure copy). |
| W13 — Leave balances | PASS | LIVE (metadata + tip panel screenshot) | Tip panel verified live in metadata (`recorded-time format (tip 567ff208)`) and screenshot: "4 Dec 2026, 10:30:00 am AEST", "1 hour" singular. |
| W14 — Manager leave | PASS | LIVE (metadata) | #283-gated screen intact and unchanged at tip: approve/reject + staffing decision, 401 + 403 error states, empty state, GM-06-Q07 cross-ref note. Findings: 401 has no sign-in affordance and Approve/Reject stays tappable under the error; 403 copy does not state the review was discarded (see L-03 — already on the NOTES-for-review list for Eslam). |
| W15 — Workforce settings | PASS | LIVE (metadata) | Payroll toggle, coverage rules, contracted-hours validation ("must be between 0 and 168"), kiosk device states all present. |
| W16 — My Hours | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W17 — My leave | PASS | SECONDARY | Tip panel is the same build as W13 (builder screenshot viewed by builder, not by me). Live metadata rate-limited. |
| W18 — Memberships | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W19 — Pharmacy hub | PASS | SECONDARY | Unaffected at tip per delta §3.3 (own fixed error string, `HubPage.tsx` unchanged). Live metadata rate-limited. |
| W20 — Kiosk | PASS | LIVE (metadata) | PIN clock-in, first-time PIN setup (OTP · PIN · CONFIRM), break handling all present; TextField + buttons present. |
| W21 — Kiosk pairing code | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. Route-label mismatch noted in NOTES §5 (`/dashboard/kiosk/pairing` vs code `/kiosk-link`) — labelling only. |
| W22 — Kiosk PIN verification code | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. Same route-label note as W21 (`/attendance-pin`). |
| W23 — Logout | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W24 — 404 | PASS | LIVE (metadata) | "Oops! / Page Not Found / 404" + recovery button present; copy verbatim from code. |
| W25 — Owner overview | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W26 — Owner onboarding | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W27 — My pharmacies | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W28 — My chain | PASS | LIVE (tip panel screenshot) | Tip panel verified verbatim and legible: D17 error + fallback "Failed to update pharmacies. Review the current links and try again." Full-screen live metadata rate-limited. |
| W29 — Workforce roster | PASS | LIVE (metadata) | Blocking-error panel present: "Publish blocked — approved leave conflict" (GM-06-Q07, as shipped — recorded only). Toolbar + assignment states present. |
| W30 — Post Shift | PASS | LIVE (screenshot) | Locked-role state verified: "Role: Pharmacist" (semibold) + "To advertise a different role, create a new post." in the Details card; preview empty state verified in the Review card: "No shift preview available" / "Enter the shift details to review the job board card." + "Review purchase" button intact. All six step cards render white/legible after repair. Notes: example role "Pharmacist" is the builder's choice for the `{label}` template (see L-04); the Review-step helper copy ("This is how your shift appears on the job board…") is not drawn (pre-existing gap, out of tip scope). |
| W31 — Shift Centre | PASS | LIVE (metadata) | Tabs Active · Confirmed · History with cross-refs to W37/W38/W39. Unaffected by the ShiftsBoard tip change (does not render `ShiftsBoard`) — confirmed in metadata. |
| W32 — Invoices | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W33 — Generate Invoice | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W34 — Invoice detail | PASS | SECONDARY | No defect on record; Wave-3 verified (recipient/issuer wording confirmed). Live metadata rate-limited. |
| W35 — Shift Centre — public | PASS | LIVE (metadata + screenshot) | Tip update verified live and correct: all 7 paged/per-tab empty states verbatim ("No saved shifts on this page", "No open shifts on this page", "No saved shifts", "No interest shown yet", "Nothing rejected", "No shifts match your filters" + "Reset filters", "No open shifts right now"), "Back to first page" pagination state, "Shift filters" drawer heading with "Close shift filters" caption, active-filters Clear-all gating note, terms-dialog overlap state intact. Finding: "Showing 1–10 of — (10 per page)" renders a bare em-dash for the total (see L-05); empty-state rows are left-aligned while the code component centres its content (builder's deliberate choice, see L-06). |
| W36 — Shift Centre — community | FAIL | SECONDARY ONLY — NOT LIVE-VERIFIED | See F-01. |
| W37 — Active Shifts | PASS | SECONDARY | No defect on record; Wave-3 verified (reduced-dates copy). Live metadata rate-limited. |
| W38 — Confirmed Shifts | PASS | LIVE (metadata) | Confirmed-shift list labelled dynamic structure, no invented bookings. Sparse but correct for its job. |
| W39 — History Shifts | PASS | LIVE (metadata) | History list labelled dynamic structure, no invented shifts. |
| W40 — Shift Details | PASS | SECONDARY | No defect on record; Wave-3 verified (reduced-dates copy; GM-11-Q02 note — recorded only). Live metadata rate-limited. |
| W41 — Find talent | PASS | SECONDARY | No defect on record; Wave-3 verified. Sample profile Sara Ahmed is code sample data (standing flag). Live metadata rate-limited. |
| W42 — Learning materials | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W43 — Chat | PASS | LIVE (metadata) | Chat list, room with bubbles, composer, mute/privacy/report controls all present. |
| W44 — Calendar | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W45 — Organisation overview | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W46 — Invite Staff | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W47 — Admin overview | PASS | LIVE (metadata) | Five admin shortcut cards verbatim with purposes; path obvious. |
| W48 — Admin manage pharmacies | PASS | LIVE (metadata) | Pharmacy list (dynamic structure) + detail tabs (Basic · Regulatory · Docs · Employment · Hours · Rate · About). |
| W49 — Staff overview | PASS | LIVE (metadata) | "Start with what needs attention now" + Next shifts + Your work actions. |
| W50 — Pharmacist onboarding | PASS | LIVE (screenshot) | All 7 steps render white/legible after repair (Basics/AHPRA, Skills, Rates, Photo ID, Getting paid, References, Profile & CV). |
| W51 — My confirmed shifts | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W52 — My history shifts | PASS | LIVE (metadata) | History list labelled dynamic structure + invoice/rate actions. |
| W53 — Shift detail (worker) | PASS | SECONDARY | No defect on record; Wave-3 verified (Apply / Counter offer / Reject). Live metadata rate-limited. |
| W54 — My roster | PASS | SECONDARY | Live metadata retrieved in the first batch: roster list labelled dynamic structure + actions. (Metadata file verified; see note in Limitations.) |
| W55 — Set availability | PASS | LIVE (tip panel screenshot) | Tip panel verified verbatim and legible: singular + plural conflict copy with "Review the affected work with the other party.", zoned-time note ("Time unavailable"), duplicate-schedule error callout "This availability schedule is already saved." Full-screen live metadata rate-limited. |
| W56 — Memberships (worker) | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W57 — Other-staff onboarding | PASS | LIVE (metadata) | All 7 steps present with purposes (Basics, Role, Skills, Photo ID, Getting paid, References, Profile & CV). |
| W58 — Explorer onboarding | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W59 — Owner setup onboarding | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W60 — Owner setup pharmacies | PASS | LIVE (metadata) | Pharmacy list + detail tabs + load-failure state ("Unable to load pharmacy setup."). |
| W61 — Reference questionnaire | PASS | SECONDARY | No defect on record; Wave-3 verified. Live metadata rate-limited. |
| W62 — Referee reject | PASS | LIVE (metadata) | Decline flow + "Open questionnaire instead" return path + privacy note (candidate sees confirmed/rejected, no reason shown). |

## Findings list

### FAIL

- **F-01 — W36 Shift Centre — community: tip update NOT independently verified (High — verification gap, not a defect found).**
  W36 is one of the three tip-changed ShiftsBoard screens (same board changes as W35:
  paged empty states, "Back to first page", "Shift filters" drawer heading, Clear-all
  gating). Its live `get_metadata` returned the Education-plan rate-limit error in both
  the first pass and the single retry, and no fresh screenshot of W36 could be taken in
  this pass. The tip builder's report claims read-back + screenshot verification, and the
  black-fill repair reports 0 dead bindings on W36 (32 rebound), but I could not confirm
  the tip states myself. **Fixer/gate action:** re-run `get_metadata` + `get_screenshot`
  on node `26:883` when the Figma quota clears and confirm the 7 empty states, pagination
  state and drawer heading match W35; do not treat this screen as gated until then.

### Low / observation findings (no screen failed on these)

- **L-01 — W1: Previous pager button appears enabled on Page 1 (Low).** Metadata shows
  Previous / "Page 1" / Next with all buttons present; the screenshot shows Previous
  visually identical to Next. If Previous is live on page 1 it should be disabled; if it
  is a disabled-state instance, the mirror does not make that visible. Fixer: check the
  instance variant / disabled state on W1's pager (same check worth doing on W2's pager).
- **L-02 — W5 (and pattern-wide): mutually exclusive states drawn simultaneously (Low).**
  W5 shows "Loading your attendance…" together with "You just clocked in. Clock out now?"
  and both Clock in and Clock out buttons. This is the mirror's stacked-states convention
  (all states documented on one screen), so it is not a product defect — but a reader
  unfamiliar with the convention can misread it as a live contradiction. Fixer: no change
  required; if the convention ever changes, these stacked states are the first place to
  split into per-state variants.
- **L-03 — W14: 401/403 error paths lack a recovery affordance (Medium — pre-existing, already on Eslam's list).**
  401 copy says "Your session expired. Sign in again and review the request." but no
  sign-in button/link is drawn, and Approve/Reject remain visible under the error. 403
  copy does not state the review was discarded and the request is still pending. Recorded
  in `NOTES-for-review.md` §1 as decisions needed from Eslam — no change made here, and
  this review does not re-decide them.
- **L-04 — W30: example role "Pharmacist" stands in for the `{label}` template (Low — decision for the gate).**
  The code renders `Role: {label}`; the builder showed "Role: Pharmacist" (first ROLES
  entry / mobile default) and recorded it in a SPEC NOTE. Acceptable as an example, but
  the gate should confirm "Pharmacist" vs the literal `Role: {label}` placeholder.
  (M83 carries the same choice; mobile preview-copy discrepancy is out of this batch's
  scope — see NOTES §5.)
- **L-05 — W35: "Showing 1–10 of — (10 per page)" renders a bare em-dash total (Low).**
  The dash stands where the total count would go. It reads as an unfinished placeholder
  in the mirror; verify against the code whether the total is genuinely unknown at that
  point (then it is faithful) or whether the mirror should show a specimen total.
- **L-06 — W35/W36: empty-state rows are left-aligned; the code component centres its content (Low — deliberate builder choice).**
  The ShiftsBoard builder left the rows left-aligned to match the existing board pattern
  and recorded it as deliberate. If the gate wants code-faithful centring, this is a
  layout change on W35/W36 (and M106).
- **L-07 — W35/W36 tip states use hard-coded black text fills (Low — noted by the preview builder).**
  The ShiftsBoard builder's empty-state condition labels/descriptions carry hard-coded
  black fills (`r:0,g:0,b:0`, no variable binding), unlike the preview-copy builder's
  variable-bound texts (2:127/2:128). They render correctly on the light ground today,
  but they will not follow a theme/token change. Fixer: rebind those texts to
  `color/text/primary` / `color/text/secondary` when next touching W35/W36.

### Recorded only — contradictions / P10 (not changed, not re-decided)

- GM-16-W02, GM-06-Q07 (W29 blocking-error panel + W14 cross-ref, as shipped),
  GM-08-Q11 (W12 strict-completion note, as shipped), GM-10-OD-10, GM-11-Q02 (W40 note)
  — all present as built, unchanged by this tip. P10: no restriction UI built anywhere
  in this batch; still blocked on Eslam's ruling.

### Standing items confirmed still open (from NOTES-for-review §2, not regressions)

- Real hero/community photos still tint panels (no web screen in this batch uses a photo
  panel except via the board card); dark-mode check still has no non-mutating method;
  focus double-ring still not drawn; SPEC NOTE frames are page-level siblings, not
  attached to screens; default (non-overlap) terms-dialog state still never drawn
  (W35 shows only the overlap state).

## Limitations (what this review could NOT verify)

1. **Figma Education-plan rate limit.** `get_metadata` was attempted for all 62 screens,
   retried once at a slower pace as instructed. Final tally: **24 screens returned live
   metadata** (W1, W2, W3, W10, W12, W13, W14, W15, W20, W24, W29, W31, W35, W38, W39,
   W43, W47, W48, W49, W52, W54, W57, W60, W62); **38 screens stayed rate-limited**
   after both passes. A single `get_screenshot` attempt for W36 after the retry also hit
   the limit, so no further Figma calls were made. Screenshots were therefore limited to
   the builder/repair screenshots already on disk, which I viewed myself: full screens W1,
   W5, W30, W35, W50, W57 (post-repair) and tip panels W7, W13, W28, W55. Screens marked
   SECONDARY above are PASS on the repair inventory + Wave-3 + builder evidence, and
   each needs a live metadata/screenshot re-check when the quota clears — W36 first.
2. **From-code, not live renders.** All screens are from-code mirrors; live verification
   against the running app is still pending the shared-account deploy (deploy limited).
   Nothing in this review was checked against a live render.
3. **Schematic convention.** These screens document states as stacked labelled panels
   rather than interactive flows, so "can the user complete the job" is judged on the
   documented path, states and copy — not on clicking through a prototype. No
   interactive prototype exists to test focus order, keyboard flow or real disabled
   states; the focus double-ring is not drawn anywhere (standing item).
4. **Contrast.** Text/background contrast was judged from the screenshots viewed
   (navy primary on white/surface, secondary body on white — both clearly legible) and
   from the token scale (violet/400 is fills/borders only, never body text). No
   instrumented contrast measurement was run on every screen; the dark-mode render was
   not checked (no non-mutating method).

## Files / evidence used

- This report: `~/workspace/chemisttasker-figma-build/full-pass/review-web-ux.md`
- Live metadata dumps: `/tmp/ux-meta/W*.txt` (ephemeral; 24 screens returned data)
- Screenshots viewed: `full-pass/repair-web-shots/W1-after.png`, `W5-after.png`,
  `W30-after.png`, `W35-after.png`, `W50-after.png`, `W57-after.png`;
  `full-pass/tip-shots/W7-panel.png`, `W13-panel.png`, `W28-panel.png`, `W55-panel.png`
- No Figma edits were made by this review.
