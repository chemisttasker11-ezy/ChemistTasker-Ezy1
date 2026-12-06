# ChemistTasker Figma mirror — completeness report

**Checked:** 2026-12-02 (AEST) · **Read-only** — no Figma edits, no code changes, no merges, no deploys, no comments.

## 0. What was checked against what

| Side | Source | Head / ref |
|---|---|---|
| Figma (built) | `~/workspace/chemisttasker-figma-build/state-wave3.json` — `screens` array | Built at PR #283 head `6c8cec4a`; Figma side unchanged since |
| Code (must be covered) | `docs/qa/grill-me-20261121/phase3/frontend-route-source-index.csv` (576 entries) + `PHASE3_FRONTEND_SCREEN_INVENTORY.md` in the same folder, both read via GitHub reviewed read tools | **New tip `567ff2081726161590b4cc8e980d64bd5a6a3992`** (branch `phase3/acceptance-20261202`, 2026-12-02 01:18 UTC) |
| Code cross-check | `frontend_web/src/main.tsx` (Vite route table), `frontend_web/src/pages/dashboard/sidebar/` listing, `frontend_mobile/app/**` route modules, `frontend_web/landing_next/app/**` page modules, all read via GitHub reviewed read tools | Old locked head `6c8cec4a` for the file reads (see §5 for the tip caveat) |

**Note on the inventory path:** the brief's `docs/qa/phase3/` path does not exist. The Phase 3 docs live at `docs/qa/grill-me-20261121/phase3/` (13 docs + 3 CSVs, including the inventory MD and `frontend-route-source-index.csv`).

**Note on the branch moving:** while this check ran, PR #283's branch moved from `6c8cec4a` to `567ff208` (2 commits: `1cac237e`, `567ff208`). The route index CSV at the new tip is **byte-identical** to the one at `6c8cec4a` (same blob SHA `385cad3d6c96227b94a398a3f05c319273e22247`, 80,762 bytes, 576 entries) — so the code route list at the tip is the same list checked here. The inventory MD and `main.tsx` could **not** be re-read at the tip: GitHub returned HTTP 429 (rate limit) on those two calls, and a 429 is a hard stop — no retries were made. The tip verdict therefore rests on the identical CSV plus the `6c8cec4a` route-file reads. If either tip commit touched a route file without regenerating the CSV, that change is outside this check and belongs to the parallel 6c8cec4a → 567ff208 delta mapping.

## 1. The two lists and their sizes

### Figma side — 222 screens (from `state-wave3.json`)

| File | Screens | IDs |
|---|---|---|
| Public (`vEWO5rnUbT3nrjBQsH99TY`) | 49 | P01–P49 |
| Dashboard + Mobile (`v27mvg0NQIkUEWwxCAz7jG`) | 62 web + 111 mobile = 173 | W1–W62, M1–M111 |
| **Total** | **222** | |

Every entry has an id, name, route, Figma node id, and source file recorded. All 7 PR #283 screens are present: W5, W14, W35, W36, M30, M106, M110.

### Code side — 576 candidate entries (from `frontend-route-source-index.csv`)

| Surface | Entries | Entry types |
|---|---|---|
| Vite (`frontend_web/src/main.tsx`) | 212 | 191 path + 21 index |
| Next (`frontend_web/landing_next/app`) | 48 | 48 page modules |
| Expo Android and iOS (`frontend_mobile/app`) | 315 | 264 route module + 40 index + 10 layout + 1 special (`+not-found`) |
| Windows kiosk | 1 | 1 native wrapper |
| **Total** | **576** | |

The inventory MD itself warns these are *candidate entries, not unique screens*: they include aliases, redirects, layouts and error modules. Normalising to "something that renders a UI":

| Surface | Renders a UI | Not a screen | Basis |
|---|---|---|---|
| Vite | 200 | 7 `Navigate` redirects + 5 `Outlet` layout wrappers | `main.tsx` route table read at `6c8cec4a` |
| Next | 46 | 2 redirects (`/contact-us` → `/contact`, `/community/sign-in` → `/login`) | Page modules read at `6c8cec4a` |
| Expo | 297 | 10 layouts + 1 special (`+not-found`, covered by M74) + 4 redirects (`/otherstaff/index`, `/otherstaff/interests`, `/pharmacist/onboarding`, `/invoices`) + 2 index aliases (`/organization/index`, `/pharmacist/index` = their dashboards) + 1 context provider (`/owner/onboarding/_context`) | Route modules read at `6c8cec4a` |
| Windows kiosk | 0 | 1 native wrapper (Tauri entry; the kiosk UI itself is W20) | Inventory MD |
| **Total screens to cover** | **543** | | |

### How the match was done

Raw route strings do **not** match 1:1, and a string-only match would falsely report ~95 Vite and ~178 Expo entries as missing. The code re-uses one component under many role-prefixed routes, and Figma uses one role-agnostic screen per component. Matching was therefore done in three passes:

1. **Exact route** (after normalising `[param]` → `:param`).
2. **Role-collapse**: Vite `/dashboard/<role>/…` → the shared screen; Expo `/<role>/…` → the shared screen; Figma's `/<role>/…` wildcards (M107–M110) match every role variant.
3. **Component identity**: the route module's rendered component was read (route modules are thin re-exports of a shared/parity component, e.g. every `manager/roster/*` route renders `<RosterParityScreen>`, every `marketplace/new/*` step renders `<MarketplaceParityScreen>`, every `marketplace/ethical/*` sub-route renders `<EthicalMarketplaceScreen>`) and matched to the Figma screen built from that component. `main.tsx` was read in full (674 lines) to resolve every Vite component.

Result of the three passes (of the 543 screens to cover): **523 covered, 4 missing, 16 not verified** (see §2–§4). Detail counts: Expo first-pass route match 126 entries (108 exact incl. 22 via the `/<role>/` wildcards, 18 role-stripped); a further 151 Expo entries covered by component/parity match; all 200 Vite and all 46 Next screens covered.

## 2. Code screens MISSING from Figma — 4

All four are mobile (Expo) routes. No Vite route and no Next page is missing.

| # | Code route | File | What it is | Evidence |
|---|---|---|---|---|
| 1 | `/shift-reviews` | `frontend_mobile/app/shift-reviews.tsx` | Shift completion reviews — worker completes post-shift reviews (`ShiftReviewsScreen`, renders `ShiftCompletionReviewsPage`: `CompletionCard`, radio + text input). Web has W2; **no mobile screen exists** (M21 is ratings *history*, a different UI). | File read at `6c8cec4a`; no M screen matches |
| 2 | `/my-hours/[id]` | `frontend_mobile/app/my-hours/[id].tsx` | Timesheet detail for one my-hours entry (`TimesheetDetailScreen`). M15 is the my-hours *list*; no detail screen exists. | File read at `6c8cec4a`; no M screen matches |
| 3 | `/otherstaff/more` | `frontend_mobile/app/otherstaff/more.tsx` | Other-staff "More" menu (`MoreScreen` + `RecentActivity`). Owner (M84), organisation (M90), admin (M93), pharmacist (M102) and explorer (M105) all have a More screen; other staff has none. Minor — same shared `MoreScreen` component as the other four. | File read at `6c8cec4a`; no M screen matches |
| 4 | `/attendance/location` | `frontend_mobile/app/attendance/location.tsx` | Location-based attendance clock-in (`LocationAttendanceScreen`, `features/attendance/`). M19 is the attendance *hub* (parity screen, a different module); this is a distinct clock-in screen with no dedicated M screen. | File read at `6c8cec4a`; no M screen matches |

## 3. Code screens NOT VERIFIED — 8 groups (16 entries)

GitHub returned HTTP 429 while fetching these route modules (and the tip re-reads), so their rendered component could not be confirmed. They are **not** counted as missing. Re-check when the rate limit clears.

| Group | Routes (entries) | Why it is probably fine / what to confirm |
|---|---|---|
| Owner shift create + applications | `/owner/shifts/create`, `/owner/shifts/[id]/applications` (2) | Create is likely the post-shift flow already covered by M83; applications has no obvious M screen — confirm both |
| Role shift detail | `/admin/shifts/[id]`, `/explorer/shifts/[id]`, `/organization/shifts/[id]`, `/otherstaff/shifts/[id]`, `/owner/shifts/[id]`, `/pharmacist/shifts/[id]` (6) | Shift boards (index) are covered by M106 ("one board, all views + role gating"); confirm the `:id` detail is a state of M106 rather than a separate screen |
| Employment-engagement detail | `/workforce/employment-engagements/[id]`, `/[id]/history`, `/[id]/rates`, `/new` (4) | List is M35; confirm the four sub-routes are states of M35 (same `workforceParity` module family) |
| Manager roster operations | `/manager/roster/operations` (1) | The other 11 `/manager/roster/*` routes render `<RosterParityScreen>` (M36, "10 roster views verbatim"); this one renders `rosterLegacy` instead — confirm whether M36 covers it |
| Owner pharmacy (singular) | `/owner/pharmacy` (1) | Module `roles/owner/pharmacy` not read; likely the single-pharmacy view covered by the M77/M88 pharmacy family — confirm |
| Owner profile detail | `/owner/profile-detail` (1) | Module `roles/owner/profile-detail` not read; likely a detail/edit state of M76 — confirm |
| Published roster | `/attendance/published-roster` (1) | Renders `WorkerPublishedRosterScreen`; presumed a state of M14 (my-roster) — weak match, confirm |
| Tip re-reads | inventory MD + `main.tsx` at `567ff208` | Blocked by the same 429; the CSV at the tip is byte-identical (see §0), so the route list is unaffected, but a tip commit could in principle have changed a route file without regenerating the CSV — the parallel delta mapping governs this |

## 4. Figma screens with NO code route — none (label mismatches only)

Every one of the 222 Figma screens maps to at least one code route/component. The following Figma screens carry a **route label that differs from the code route** while depicting the same screen — these are labelling issues in the Figma build, not missing or extra screens:

| Figma screen | Figma route | Code route(s) | Same screen? |
|---|---|---|---|
| P44 Share QR | `/share/:code` | Vite `/share/qr` (`ShareQrPage`) | Yes — component identical; no Next page exists for it |
| P45 Membership apply | `/membership/apply` | Vite `/membership/apply/:token`, Expo `/membership/apply/[token]` | Yes — label omits `:token` |
| P46 Referee questionnaire | `/referee/:token` | `/referee/questionnaire/:token` (Vite, Next, Expo) | Yes — shortened label |
| P47 Referee reject | `/referee/:token/decline` | `/onboarding/referee-reject/:token` (Vite, Next, Expo) | Yes — different path, same `RefereeRequest` decline mode |
| P49 404 | `*` | Vite `/*` (`NotFoundPage`), Expo `+not-found`, Next not-found handling | Yes — 404 state |
| W20 Kiosk | `/dashboard/kiosk` | Vite `/kiosk` (`KioskPage`) | Yes — no `/dashboard/kiosk` route exists |
| W21 Kiosk pairing code | `/dashboard/kiosk/pairing` | Vite `/kiosk-link` (`KioskNoticeCode` kind=pairing) | Yes in substance — code display screen; no pairing *page* or `/dashboard/kiosk/pairing` route exists |
| W22 Kiosk PIN code | `/dashboard/kiosk/pin` | Vite `/attendance-pin` (`KioskNoticeCode` kind=pin) | Yes in substance — same as W21 |
| W1–W19, W25–W62 (most W screens) | Role-agnostic `/dashboard/…` | Role-prefixed Vite routes, e.g. `/dashboard/owner/shifts`, `/dashboard/pharmacist/invoice` | Yes — one Figma screen per shared component (verified via `main.tsx`) |
| M6 Verify email, M7 Verify mobile | `/verify-email`, `/verify-mobile` | Expo `/verify-otp` (single OTP route) | Yes — two Figma screens for the email/mobile variants of the one OTP flow |
| M18 Kiosk pairing code | `/kiosk-pairing` | Expo `/kiosk-link` (`KioskLinkPrompt`) | Yes in substance — label differs |
| M23–M26, M28–M36 | `/booking-requirements`, `/cancellations`, `/memberships`, `/settings/app-preferences`, `/timesheets`, `/leave-balances`, `/leave-requests`, `/award-preview`, `/payroll-config`, `/payroll-export`, `/work-settings`, `/employment-engagements`, `/roster` | `/offer-requirements/[id]`, `/booking-cancellations`, role `/memberships`, `/app-preferences`, `/workforce-timesheets`, `/workforce/leave-*`, `/workforce/award-preview`, `/workforce/payroll-*`, `/workforce/work-settings`, `/workforce/employment-engagements`, `/manager/roster/*` | Yes — Figma uses short labels for the same parity/shared screens |
| M74 Not found | `+not-found` | Expo `/+not-found` | Yes — leading-slash label difference only |
| M89 Organisation billing | `/organization/profile?billing=1` | `/organization/profile` (+ `?billing=1` query param, verified in `profile.tsx`) | Yes — billing state of M86 |
| M107–M110 | `/<role>/calendar`, `/<role>/chat`, `/<role>/hub`, `/<role>/invoice` | Every role variant (`/owner/calendar`, `/pharmacist/chat`, …) | Yes — wildcard screens covering all role variants (22 Expo entries matched this way); M110 also covers `/invoice/new` and `/invoice/:id` (list/generate/detail) |

Resolved the same way (not missing): Next `/contact-us` and `/community/sign-in` are **redirects**, not screens (`/contact-us` → `/contact`, covered by P41; `/community/sign-in` → `/login`, covered by P31). Vite's 7 `Navigate` and 5 `Outlet` entries are redirects/layouts, not screens. Expo's 10 layouts, 4 redirects, 2 index aliases and 1 context provider are not screens.

## 5. Caveats and findings (not coverage, but the parent should know)

1. **Tip caveat (see §0).** The CSV at tip `567ff208` is byte-identical to `6c8cec4a`, so the route list is the same. The inventory MD and `main.tsx` at the tip could not be re-read (GitHub HTTP 429, hard stop, no retries). If a tip commit changed a route file without regenerating the CSV, the parallel delta agent's mapping is the authority for that change.
2. **The 7 PR #283 screens are present, not missing:** W5 (attendance), W14 (leave requests), W35 (public shifts), W36 (community shifts), M30 (leave requests), M106 (shifts board), M110 (invoices) — all verified in the match.
3. **`state-wave3.json` source citations are often wrong.** Many W/M `sourceFile` values name files that do not exist at the locked head — e.g. `frontend_web/src/pages/dashboard/sidebar/MyRatingsPage.tsx`, `…/KioskPairingPage.tsx`, `…/KioskPinPage.tsx`, `…/AdminOverviewPage.tsx`, `…/InvoicesPage.tsx`, `frontend_mobile/app/verify-email.tsx`, `frontend_mobile/app/kiosk-pairing.tsx`. The real components live elsewhere (`features/ratings/ReceivedRatingsPage`, `features/workforce/…`, `pages/attendance/…`, `sidebar/rewards/`, `sidebar/hub/`, `sidebar/chat/`, …). The screens themselves match the real code components — this is a record-keeping error in the build state file, not a coverage gap — but any future audit that trusts those paths will look in the wrong place.
4. **Coverage is by component, not by pixel.** This check verifies that a Figma screen exists for each code screen (route → component → Figma screen). It does not verify that each Figma screen is visually faithful, complete, or live-rendered — the build notes themselves say all screens are from-code, not live renders.
5. **Parity-module screens cover many routes by design.** E.g. M36 (roster) covers 11–12 manager roster routes, M49 covers all 6 marketplace-new steps, M82 covers owner onboarding steps 1–3 + review, M94 covers both pharmacist and other-staff dashboards, M106 covers every role's shifts board. That is why 111 mobile screens can cover 304 Expo modules.

## 6. Verdict

**Not complete: 4 screens missing, all mobile (Expo).** The Figma mirror covers 523 of 543 code screens at the tip; the 4 missing screens are:

1. **`/shift-reviews`** — mobile shift completion reviews (`frontend_mobile/app/shift-reviews.tsx`).
2. **`/my-hours/[id]`** — mobile timesheet detail (`frontend_mobile/app/my-hours/[id].tsx`).
3. **`/otherstaff/more`** — other-staff More menu (`frontend_mobile/app/otherstaff/more.tsx`).
4. **`/attendance/location`** — mobile location attendance clock-in (`frontend_mobile/app/attendance/location.tsx`).

No Vite route and no Next.js page is missing. All 7 PR #283 screens are present. A further 8 groups (16 route entries, §3) could not be verified because GitHub rate-limited (HTTP 429) the last file fetches — they are likely covered (mostly states of M35/M106/M36) except `/owner/shifts/[id]/applications`, which has no obvious Figma screen and should be confirmed first when the limit clears.
