# Wave 35 Web — saved availability recovery
**Route proven in depth:** `/dashboard/pharmacist/availability`. Limited genuine-empty proof also covers the Other Staff and Explorer route aliases, which mount the same owner. [Exact revisions](source.txt) and [browser replay](playwright.local.mjs). This is local synthetic Web evidence, not installed-device, seeded server, staging, provider or release acceptance.

## What went wrong and what changed
On a 503, two identical initial GETs failed. After the short notification went away, the regular card said “No time slots added yet,” the matching-shift checkbox looked unchecked, and Add remained active. Manually refreshing Dates off recovered just its view; regular hours and their matching preference remained falsely empty. The exact previous source reproduces this at 390×960 and 1440×960 in both themes.

The page now owns one canonical authenticated availability read. Date-off and regular views render the same verified rows. Initial pending, read failure, denied authorization, actual empty, and populated are distinct. One “Refresh saved availability” read-only action is visible for recoverable uncertainty. Reading never submits or repeats a mutation. Existing Date Off approval/version matching and idempotent explicit retry are maintained. The private Calendar and saved availability-review controls retain independent data authority and state. No backend policy, payload, shared design tokens, Expo, frozen boards, or Phase 3 source changed.

Prior rows and same-session draft fields can remain visible during transient failure, with actual Save/Add/Delete unavailable until verified current read. The checkbox is a per-draft value for creating a regular slot: verified regular entries supply its default only until a user edits it. Authorization denial clears rows, private draft data and saved-change retry. Session and revision guards reject superseded actions. Confirmed offline Date-Off writes trigger one coherent read; an uncertain Date-Off request retains its exact ID for an explicit retry, not a replay. If a regular write is partly confirmed or uncertain, the form waits for its sibling responses, keeps positively confirmed records, disarms submitted dates and asks the user to verify with a read and explicitly select any still-needed dates. This includes unchanged original recurring end bounds even if that date isn't an occurrence. Distinct later edits/checkbox/notes remain intact. Validation, time rules, date policy and existing endpoints remain unchanged.

## Rendered evidence
| Viewport/theme | Previous failed read in regular area | New persistent recovery | Keyboard recovery |
| --- | --- | --- | --- |
| 390 light | [Before](screens/before-390-light-outage-settled-bottom.png) | [After](screens/after-390-light-outage.png) | [Focused](screens/after-390-light-outage-keyboard.png) |
| 390 dark | [Before](screens/before-390-dark-outage-settled-bottom.png) | [After](screens/after-390-dark-outage.png) | [Focused](screens/after-390-dark-outage-keyboard.png) |
| 1440 light | [Before](screens/before-1440-light-outage-settled-bottom.png) | [After](screens/after-1440-light-outage.png) | [Focused](screens/after-1440-light-outage-keyboard.png) |
| 1440 dark | [Before](screens/before-1440-dark-outage-settled-bottom.png) | [After](screens/after-1440-dark-outage.png) | [Focused](screens/after-1440-dark-outage-keyboard.png) |

The outage compares the same synthetic view, theme and data; the new screenshot is scrolled to the new recovery placement rather than misleadingly cropped to align a control that did not exist. Files also include verified-empty and populated Time Slots controls at both sizes/themes. [390 dark real empty before](screens/before-390-dark-empty-end-time-slots.png) vs [after](screens/after-390-dark-verified_empty-end-time-slots.png) confirms the owned text contrast fix while keeping editing and brand intact. The existing dark mini-calendar's light surface/low-contrast mostly inactive labels still need a separate matched calendar pass and are not claimed fixed.

Dark mode’s legacy inheritance swallowed both headings and bottom state copy. Only the owned page title/slots heading/slots state opted into canonical theme ink. Existing styling, branded shells, selected date highlights and form composition were preserved. The action remains visible with a 44px target, no MUI keyboard pulse, 2px brand outline, and stable programmatic focus on the Saved availability section during recovery. Photographic/brand resources outside this operational surface are untouched. Applied repository design-system state guidance, Impeccable hardening/craft-floor (actual normal/focused render, state and authority), and the Senior Package handbook's exact-source and matched viewport/role/state distinction.

Actual painted pixels from all four PNGs verify Retry text contrast **5.109:1 light / 7.729:1 dark**, and focused outline **11.122:1 light / 8.084:1 dark**. The [Pillow sampler](pixel-contrast.py), [RGB/count output](contrast.json) and associated focused JSON receipts are included. Scope-limited axe checks cover recovery, not unchanged surrounding calendar and travel panels. The focus snapshots show actual Chromium rendering, not design concepts.

## Exact-source tests
- 18/18 local hermetic Vite Chromium cases: 12 viewport/theme outage/true-empty/populated checks; repeated 503 and single explicitly recovered GET, live status and keyboard scope; retained drafts and 403 clearance; idempotent date-off retry; one confirmed/one missing regular save with explicit reselect of only the missing date and preserved edits; recurrence boundary; and two limited empty aliases. Three intentional fixture mutation journeys use intercepted synthetic records; all unconfigured writes and external requests are blocked. No live system or provider was contacted. The unchanged Google Maps shell may attempt an SDK request; the fixture blocks it before network.
- 8 scoped axe scans (normal and keyboard recovery at four width/theme combinations), 0 violations. Full assistive-technology coverage and surrounding calendar review are not inferred.
- 18/18 focused Shared Core / mounted dates-off client checks, including unchanged mobile comparator; production Vite build and complete Vite app TypeScript passed.
- No new backend/Expo test claim, hosted gate, deployment or publication by this lane. Independent review of exact successor stays separate.

## Replay
Make a clean worktree of the exact candidate in `source.txt`. Install existing dependencies per repository instructions including exact Shared Core build. In `frontend_web` run `VITE_API_URL=http://127.0.0.1:8000 npm run build -- --outDir /tmp/w35-availability-after` and `node node_modules/vite/bin/vite.js preview --outDir /tmp/w35-availability-after --host 127.0.0.1 --port 46861 --strictPort`. The Playwright harness supplies all API data and no server should listen on port 8000. From `frontend_web/e2e` copy the archive's local config into that folder and run:

```bash
export CT_AVAILABILITY_PORT=46861 CT_AVAILABILITY_SCREENSHOTS=1
export CT_AVAILABILITY_AXE_FILE=/absolute/path/to/installed/axe-core/axe.min.js
CT_AVAILABILITY_RESULTS=/tmp/w35-after-390-dark node node_modules/@playwright/test/cli.js test \
  --config playwright.local.mjs --grep 'outage and keyboard.*390px dark'
```

Repeat for 390-light and both desktop themes, “verified empty”, “populated”, targeted contract cases and aliases. The restricted local Chromium binary is selected with `CT_CHROMIUM` if needed; run one test per process for that binary. The included `baseline-probe.mjs` is the original failing-state contract reproduction, intended for the older baseline build only. To recompute rendered contrast run `python3 pixel-contrast.py screens`.
