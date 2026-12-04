# Phase 4 Wave 39 · Calendar work note staff directory

**Candidate:** `1c3f9c7492effd11c10be982b90bbd68b4013cf2`, tree `380b5167946f4d17e5842ce799832c8afc213faf`  
**Role and route:** Delegated Roster Manager, `/dashboard/admin/101/calendar?workspace=internal&pharmacy_id=101&date=2026-12-04` → Add Work Note.

## Product change

An unavailable staff directory no longer looks as if nobody works at that pharmacy. In the existing branded dialog, the amber notice explains the problem and reassures the user their draft remains. **Retry staff directory** calls the same authorized paged GET on the same pharmacy, not the calendar feed or any write path. The field remains unavailable until the read succeeds, while title, details, date, notify choice and recurrence stay editable and intact. A pending retry is visually defined and keeps keyboard focus in the dialog. A second failure restores focus to Retry; a successful populated response returns it to Assign to. Terminal denial does not offer an unusable retry.

The existing backend active/same-pharmacy conditions are reflected in the selection UI, not replaced. A staff-specific note cannot submit from an unknown or stale directory. A verified directory still permits a deliberately unassigned note, including after a successful empty read, and editing an existing unassigned note is unchanged. Obsolete draft IDs cannot be silently dropped: the user is given a direct **Remove unavailable staff** action before saving. An explicit General note remains saveable under its original conditions, without a directory dependency or implicit conversion.

No routing, backend, permissions, calendar date rules or other dialogs were changed. The palette stays within existing semantic amber and violet focus tokens. The loaded reference dialogs and full viewports show 0 changed pixels above a 1% channel tolerance in all eight 390/1440 light/dark captures.

## Exact verification

- **21 new Chromium checks:** 16 matched completed states (healthy, true empty, transient retry, terminal denied) at 390/1440 light/dark; five controls for General notes, deliberately unassigned create/edit, explicit obsolete assignee removal, and stale response protection after same-site note authority revoke/regrant.
- **3 existing Calendar wire Chromium** checks retained: recurring event payload, assigned note validation and draft retention on backend rejection, recurring note completion. Only fixture metadata now supplies the real API's existing identity/active fields.
- Full Vite application TypeScript and production Vite build passed on identical runtime source `9f8a7417`. Since then only the Playwright fixture/assertions changed.
- **8 scoped Chromium axe** samples (four focused action, four focused pending) found no violations. Exact actual Retry text vs underlying tint is **10.901:1 light / 15.339:1 dark**. The painted top and left focus ring are **9.923:1 light / 8.084:1 dark**; focused pending outline **11.122:1 light / 7.571:1 dark**. Action is 44px high. These are scoped checks, not general WCAG, full audit, or assistive-technology acceptance.
- The visual originals are from `5d8b4253`, whose two touched Calendar runtime files match the staged baseline. The original fixture reproduced identical-looking outage vs successful empty at both widths and themes; live external traffic is intercepted and blocked. Any validated POST/PATCH in the controls is synthetic and terminally captured by the test, not made to production/staging or a provider.

## Review evidence and replay

Start with `screens/before-dark-390-outage-dialog.png` → `screens/after-dark-390-outage-dialog.png`; use `screens/after-dark-390-focused-dialog.png` and follow to `after-dark-390-pending-dialog.png` and `after-dark-390-recovered-dialog.png`. Equivalent light and 1440 screenshots and viewport captures are included. JSON receipts include exact scoped GET signals, final source, and measured focus bounds and colors. Run `python3 sample-calendar-focus.py screens` to independently derive painted contrast from full-screen PNGs. Compare healthy appearance with `healthy-visual-controls.txt`.

Build source locally (existing dependency lock): from `frontend_web` use `VITE_API_URL=http://127.0.0.1:8000 npm run build -- --outDir /tmp/w39-candidate` and serve output over localhost with Vite Preview. Place companion `playwright.local.mjs` in the checkout's `frontend_web/e2e`. From there run: `CT_CALENDAR_PORT=46914 CT_CALENDAR_SCREENSHOTS=1 CT_CALENDAR_RESULTS=/tmp/w39-results CT_CALENDAR_AXE_FILE=/path/to/axe.min.js CT_CALENDAR_SOURCE=$(git rev-parse HEAD) node node_modules/@playwright/test/cli.js test --config playwright.local.mjs`. For the restricted single-process Chromium runner used here, additionally set `CT_CHROMIUM=/path/to/chromium` and run one `--grep` case per process. The baseline probe file deliberately expects the original issue and is for the original source only. Verify the retained packet with `sha256sum -c SHA256SUMS`.

## Separate open product finding

In a two-pharmacy fixture, choosing pharmacy 102 while on the fixed delegated route `/dashboard/admin/101/calendar` repeatedly rewrites the query's pharmacy to 101 and 102 and remounts the Calendar subtree. The standalone diagnostic **reproduced this on the exact staged pre-change source b02f73c5 with healthy directories** and observed six 101/102 scoped directory pairs; no writes or external calls. See `logs/site-diagnostic-baseline.log` and `calendar-site-diagnostic.local.spec.mjs`. This separate selector/route issue is not addressed by this wave; do not infer cross-site workflow acceptance from the successful same-site authority race.
