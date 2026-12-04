# Wave 15: worker Availability saved-slot recovery

- Baseline `2ee6d0398a864a13ced7978b9bf0eb9a856a131b`, route component `frontend_mobile/app/pharmacist/availability.tsx`.
- Candidate `95b2d30d`, with the same source effect, scoped GET, write policies and offline/Dates Off behavior. On a failed read the offline path can still stage an allowed draft; online Add remains blocked until a successful read, and looks disabled. No native app was installed.
- Prior mounted baseline measured the only recovery action about 892 px above disabled Add and roughly 1,100 px above the list’s failed state. It cleared browser focus to the body after a successful Enter. A worker editing dates and notes had no nearby way forward.
- Candidate places a short explanation and same read-only action directly beside Add and again at the separate saved-slots failure (not a second operation). The duplicate entry points share a synchronous turn guard. During explicit retry the response remains scoped to the worker and the UI reflects the in-progress read. Browser keyboard focus returns to Add or saved slots if the retry still held focus when the result arrives; moving to Notes is respected. Typed dates/Notes and user-selected notification options survive. A genuinely empty result has no error controls.
- No change to the underlying service calls, validation, offline mutations, queue rules, notification edits, delete confirmation, eligibility or route guards.

## Matched actual rendering
The real Expo route component was mounted in React Native Web with actual Paper/theme components and app fonts. Fixture renders compare 320 and 390 CSS px, same outcome and role, plus a genuine 200-empty control at 390. The manual draft is synthetic and never sent. Scope excludes OS text scaling, installed keyboard/screen-reader behavior, app navigation, actual user accounts and providers.

- [320 before disabled Add](before/composer-error-320.png) · [320 after](after/composer-error-320.png)
- [390 before disabled Add](before/composer-error-390.png) · [390 after](after/composer-error-390.png)
- [390 before saved slots](before/saved-slots-error-390.png) · [390 after](after/saved-slots-error-390.png)
- [390 recovered](after/saved-slots-recovered-390.png) · [390 true empty](after/true-empty-390.png)

Mounted regression: 35 passing across availability dirty/notification scope, retry coalescing, offline scope, and delete confirmation. Expo full source-mapped TypeScript passed. Real RNW: 3 baseline and 5 candidate browser scenarios; scoped axe WCAG 2.0 A/AA and 2.1 AA at 320/390 saw no violations in the two new action regions. Both targets are at least 44px. Each intentional retry makes exactly one additional saved-availability GET even with repeated Enter; no additional location read, no POST or other writes; pending user focus is not stolen. The replay blocks all off-loopback URLs and non-GET requests.

## Portable replay
Use the archived fixture with locked mobile dependencies and fonts from the repository’s Expo Inter and Outfit packages (see the five filenames in `index.html`). Set `CT_SOURCE_ROOT` to the reconstructed source checkout, `CT_VITE`, `CT_PLAYWRIGHT`, `CT_AXE_JS` to their installed binaries/modules, `CT_FIXTURE_FONTS` to that font directory, `CT_CHROMIUM` to local Chromium, and `CT_EVIDENCE_OUT` to a fresh directory. Link the fixture’s node_modules to the locked mobile dependencies. Run `bash run.sh before composer:320 composer:390 empty:390` on the baseline and `bash run.sh after composer:320 composer:390 slots:390 moved:390 empty:390` on the candidate. Vite exposes localhost only; the fixture suppresses actual provider and background mutation paths. See `before/checks.jsonl` and `after/checks.jsonl`.

Independent visual GO at exact 95b2d30d: adjacent read actions serve different scroll positions, actual disabled Add separates from recovery, and true empty, retry and confirmed saved-slot states remain distinct at 320/390. Additional matched animation-stable rerender confirms the floating Notes label is not overlapped.
