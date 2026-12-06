# Rework report — M112 → Ratings history (/profile/ratings/history)

**Done:** 2026-12-02 (AEST) · **File:** ChemistTasker — Dashboard + Mobile (`v27mvg0NQIkUEWwxCAz7jG`), page "03 — Mobile screens" (26:2138)
**Frame:** M112, node `55:1470`, renamed "M112 — Ratings history (/profile/ratings/history)" · **New size:** 390×698 (was 390×1434) · **Position unchanged:** x=0, y=68620
**State files NOT edited:** `state-wave3.json`, `locked-head.json` untouched, as instructed.

## Sources read (commit 567ff208, branch `phase3/acceptance-20261202`, repo `chemisttasker11-ezy/ChemistTasker-Ezy1`)

- `frontend_mobile/app/profile/ratings/history.tsx` (3 lines) — route module exists at the tip and renders `<TrustRewardsScreen screen="ratings-history"/>`. It does **not** render the shift-reviews component, so the rework went ahead (no STOP condition met).
- `frontend_mobile/features/parity/trustRewards.tsx` (full file) — `TrustRewardsScreen`, `screen='ratings-history'` branch:
  - `ParityPage` title **"Rating history"**, subtitle **"Relationship-level ratings received from pharmacy owners and administrators."**
  - `Section` **"Reviews"**: one `DataRow` per rating — title `{stars} / 5 stars`, subtitle `{comment || 'No written comment'} · {date}`, status **"Received"**, tap → `/profile/ratings/{id}/report`; empty state title **"No ratings yet"**, body **"Ratings appear after eligible pharmacy relationships submit feedback."**
- `frontend_mobile/features/parity/ParityUI.tsx` (full file) — `ParityPage`/`Section`/`DataRow` rendering: error state title **"Unable to load"** with retry; loading state; `DataRow` status pill + chevron.
- `frontend_mobile/features/parity/statusTone.ts` — `statusToneFor("Received")` matches no red/amber/green/violet rule → **neutral** tone, so "Received" is rendered as muted text, not a coloured pill.
- `trustRewards.tsx` load error default: **"Unable to load trust and rewards data."**

## What changed (M112 only; M21 untouched)

- Frame renamed to "M112 — Ratings history (/profile/ratings/history)". Header (`MobileHeader`) and `Nav/ShellTabBar` instance kept as-is.
- Title → "Rating history"; subtitle → "Relationship-level ratings received from pharmacy owners and administrators."
- Old shift-reviews content removed: intro text, "Refresh reviews" row, both CompletionCard frames (unreviewed + reviewed), pagination row, and all shift-reviews state lines (14 nodes removed in total).
- New **"Reviews"** section card (reused the old `review` frame, surface fill + border kept): heading "Reviews"; one `DataRow` (labelled structure, no specimen invented) — title "Stars / 5 stars", subtitle "Rating comment · Date received", status "Received" (muted = neutral tone per `statusTone.ts`), chevron "›"; note "Tapping a rating opens Report rating (/profile/ratings/[id]/report)." (navigation is verbatim from the `onPress` in code).
- **"States"** card rewritten: API-data note ("Stars, comments and dates are API data — shown as labelled structure, no specimen rating invented."), "No ratings yet" / "Ratings appear after eligible pharmacy relationships submit feedback.", "Unable to load" / "Unable to load trust and rewards data. — Retry", "Loading…".
- Tokens: Inter body + Outfit display; all fills and font sizes bound to the file's variables (text/primary, text/secondary, text/muted; `typography/body-large/size` 15, `body-small/size` 13, `label-medium/size` 12.5, `title-medium/size` 18). No new tokens/variables, no hard-coded colours or font sizes, no photos, no P10/contradiction UI. Editable layers only.

## Verification (live read-back)

- `get_metadata` on `55:1470`: frame 390×698; children header y=0 h=56, content y=56 h=574, tab bar y=630 h=68 — geometry exact, no overflow.
- Full text audit of the frame: zero remaining shift-reviews strings ("shift review", "Did this worker", "Save shift", "pharmacy notification" all absent).
- Screenshot of `55:1470` viewed: title, 2-line subtitle, Reviews card (row + note), States card all render cleanly — no clipped text, no overlapping elements.
- M21 (`26:2733`) re-read after the work: still "M21 — Shift reviews (/shift-reviews)", 390×380, original copy intact — untouched.

## Build notes / open questions

- The first edit script threw on `counterAxisAlignment` (not a Frame property; correct name is `counterAxisAlignItems`) and the harness rolled its mutations back. The rework was recovered in two follow-up scripts (rebuild DataRow from fresh text nodes, then cleanup + retitle + rebind). Final state verified as above; no canvas damage.
- The DataRow width is 324px vs the card's 326px inner width (2px short; FILL set twice, no effect). Cosmetic only — left as-is.
- The tab bar's hero "Roster" label sits at the very bottom edge of the 68px tab bar, as in the other M screens (instance untouched, pre-existing rendering).
- Open question for the coordinator: the `state-wave3.json` M21 record (wrongly `/profile/ratings/history`) still needs correcting to `/shift-reviews` — out of scope here, as instructed.
