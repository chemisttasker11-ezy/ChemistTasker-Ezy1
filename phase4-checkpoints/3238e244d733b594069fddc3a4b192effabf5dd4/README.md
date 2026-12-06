# Verify pharmacy access, availability, public imagery and kiosk review

Previous exact product source recorded in backup: `c75ef5feb06443030abaa5a9f3212be8de718372` (tree `845ceb4e16d6213e33438f165ed4d96f32f37415`).

New exact product source: `3238e244d733b594069fddc3a4b192effabf5dd4`.

Expected tree: `a57b316a3b49899689f84dca3c3cb3178b9e5fa8`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Exact isolated candidates merged as disjoint file sets; combined source was compared byte-for-byte against each tested source. See the scoped results below.

# Wave 96 Web: Manage Pharmacies access recovery (J02)

Base: `c75ef5feb06443030abaa5a9f3212be8de718372`. Candidate: `cd7677d39e31217686f0cb2a8249f0d3bc7e8041` (tree `244308b1d10db7d36dba04e7686ba10b76518a73`). Scope: Vite's existing owner and organisation Manage Pharmacies shell and focused browser checks. No API, business-rule, claims, data, role, navigation, design-system or provider changes.

When the owner setup lookup was unavailable, Retry called the pharmacy list directly instead of rerunning the setup check. It now retries the same role-specific sequence. It does not present the list as empty during an outage. A confirmed 403 removes current pharmacy content and offers the overview for the role the person is using, instead of a futile Retry or an owner setup redirect. An organisation's recoverable read still retries that list only and applies its existing assigned-site filter.

## Candidate route evidence

| Real synthetic route | Scoped browser proof |
| --- | --- |
| `/dashboard/owner/manage-pharmacies` | Initial setup 503; keyboard Retry with another 503 calls the same setup read and no new screen-list read; subsequent recovery runs setup then list and shows the owner card. |
| `/dashboard/owner/manage-pharmacies/my-pharmacies` | Actual sidebar route opens the existing scoped detail for pharmacy 101. Confirmed-empty test follows existing Add Pharmacy action to its dialog; no save. |
| `/dashboard/organization/manage-pharmacies` | Region admin: same transient list recovery; does not call owner setup; continues through real My Pharmacies navigation. |
| `/dashboard/organization/manage-pharmacies/my-pharmacies` | The permitted site opens; an out-of-scope row is neither displayed nor selected or used for team reads. Separate confirmed 403 gives a keyboard-operable Organisation overview route, with no Retry or owner action. |

The four keys previously have 0 in the authoritative All Routes workbook. Overview receives no new route credit (transition only). Explicit exclusions: provider, live auth or pharmacy activity, submissions, a whole J02 journey, installed-device acceptance and deployment.

## Verification

- Production Vite build and all 4 focused Chromium cases passed (`build.log`, `candidate.log`). Baseline owner test recorded no setup GET on Retry, and matched dark baseline confirmed the 403 had only Retry. Baseline production app source matches the candidate's parent Web and Shared Core source byte-for-byte.
- Genjutsu thesis: patient, compact recovery that explains whether to retry or leave, using the unchanged violet, navy, typography and original actions, without new motion. Healthy 390px source images pixel-/byte-identical. Matched 390px at 150% light/1440px dark retry and denied screenshots reviewed; no horizontal overflow; direct actions are 48.75px and 44px tall with keyboard focus. Scoped Axe found no violations for either state (`visual.log`). Real UI documents and API responses were local fixtures.
- Full Vite app TypeScript no-emit check passed (2,918 files with zero diagnostics; `types-final.log`). An earlier optional adjacent editor run yielded three green cases before a browser guest crash; no clean claim is made for that entire optional suite.

# Expo J10: Availability review and Add dates handoff

Canonical base `c75ef5feb06443030abaa5a9f3212be8de718372`. Isolated candidate `774fd98ffe37c22f02ea5959aa46316c356bfec0` (tree `48dbbd8fecd346c6498335cca157b0010dbc42fd`). The actual Expo wrapper files for `/pharmacist/availability` and `/explorer/availability` are mounted with real screen, shared UI and Shared Core read transport in RNW; navigator/device/map seams are synthetic and remote requests are forbidden.

- Both exact baseline role routes with confirmed zero availability displayed reminder choices and a disabled confirmation, but no contextual path to Add dates. Candidate shows a named Add dates action only after authoritative confirmed zero; a 503 remains a refreshable failure, not an empty instruction. Existing saved-date confirmation and reminder controls are unchanged.
- Keyboard Enter on the new action reaches the actual same-route heading; pressing Tab next lands on Specific dates. On compact/enlarged displays, composer modes stack instead of clipping and the calendar legend wraps. The prior calendar date grid and 44px touch target rules remain. Native code requests focus at the same heading after a nonanimated scroll; actual screen reader or installed-device behavior is unverified.
- Genjutsu thesis: get the worker directly from confirmed empty review to their existing composer without distracting motion or flattening the branded controls. Before/after healthy controls at 390px are byte-identical for both roles (SHA-256 `d1c95df4f456a5ae500a8678df6f8c77493c00339db2b6f0e338e124a59a30a4`). Visually inspected the compact date composer and its paper surface, purple actions, tinted palette, familiar focus ring and intact calendar structure.
- Chromium: 4 baseline controls, 5 candidate profiles including pharmacist 320/140%, Explorer 320/200%, both 390 healthy controls, and Explorer 503→one same-account refresh→confirmed-empty Add dates→existing editor. Compact assertion checks label fit, separated ≥44px controls and in-bounds legend. Every profile logs zero writes; no date, reminder or Talent post was saved.
- Expo no-emit, 35 adjacent delete/unsaved/offline Node tests and 6 Shared Core client tests. Evidence: `baseline-final.log`, `browser-reviewed.log`, `types-exact.log`, `adjacent-final.log`, `adjacent-core.log`, PNGs in `baseline/` and `reviewed/`.
- Both canonical route keys had no prior evidence in published `8e8b2c8` workbook; eligible +2 separately scoped roles. Not the whole J10, role layout/guard coverage, live availability, write settlement, public Talent Board, production, physical device or release acceptance. No push, merge or deployment.

# Wave 96 Public J15: organisation cover and public shift handoff

- Isolated commit `b631bd9d8e9fc9214da809aa557f87943594d48e`; tree `c0c567776c45d99b054d629d56981a8e77e4ab9d`, parent `c75ef5feb06443030abaa5a9f3212be8de718372`. Existing production baseline `9385303` matches the exact parent for all Next, Web shared UI and Shared Core files. Only the Public organisation profile and its existing browser spec changed.
- A 404 for decorative cover media previously left a broken glyph and a blank 120px (phone) / 175px (desktop) band above otherwise valid information. The new failure handler falls back to the app's existing no-cover layout, without changing the profile request, adding a retry or replacing a broken photo with an unrelated photo. Success imagery HTML, style and metadata policy are unchanged; no shared provider, Board implementation, route, permissions, caching or backend changes.
- Production Next build and its TypeScript stage passed. Both newly added failed-cover tests failed against the existing production build for the intended missing fallback assertion, then passed against the candidate. All 10 focused repository Chromium tests passed, including three scoped Axe profiles with zero findings, working photo, true missing/denial, 503 same-profile keyboard retry with focus restoration and scoped shift destination.
- Additional matching Chromium matrices: 16 baseline and 16 candidate runs, 320px with 137.5% root text scaling and 1440px, reduced motion, light theme, loopback only. The two valid-photo controls decoded the existing asset. Fourteen unchanged-state image pairs pixel-identical, including healthy photo at both widths, and both candidate failed-cover screenshots pixel-identical to the original authored no-cover shell. I inspected both widths: hierarchy, violet action and navy/Outfit identity are intact; no broken placeholder or new motion. Confirmed CTA keyboard activation, real rendered Public Job Board and exact organization query on the Board read for successful profiles, unfiltered only upon missing/denied, 44px+ actions and no horizontal overflow.
- Separate verified baseline diagnostic: an isolated 503 from session refresh (distinct from profile lookup) activates the generic reconnect gate and prevents the directory GET on both widths. Normal signed-out 401 and directory-only 503 remain distinct. This shared PublicRuntime/AuthProvider behavior is unchanged, requires separate ownership across public surfaces, and is not counted as a profile regression fix.
- Existing `Public /organization/:slug` and `Public /shifts/public-board` route credit unchanged; this is deeper evidence, not a new route or full J15 claim. No real authentication, provider, user write, device, staging, merge, push or deployment.
- Evidence: `candidate-build.log`, `baseline-committed-regression.log`, `candidate-suite.log`, `baseline.log`, `baseline-additional.log`, `candidate.log`, `visual-diff.log` and paired PNGs. Fixture refresh POSTs are loopback mocks; no business mutations.

# Kiosk J07: retain a confirmed manager-review receipt across a failed queue check

- Isolated base `c75ef5feb06443030abaa5a9f3212be8de718372`; clean candidate `b11340d67a5f95076bc445aaea939ad33956125f` (tree `d1038f231f9a3d638686c5417e9c23a4ed447d4a`). Only the kiosk page and two focused tests changed. Existing standalone kiosk route; +0 new route coverage.
- Baseline pre-existing browser behavior reproduced at both widths: after a successful sync returned `needs_review`, the next local queue status read failed, replacing the verified outcome with “Attendance upload couldn’t be confirmed” and an instruction to sync again.
- Candidate production standalone Chromium: 2/2 exact cases at 640×850 with 150% root text and 1280×850 with 100% text. Simulated authority outcomes only: a still-permitted known worker receives a local queued receipt during extended offline operation, with no false confirmed or review copy; a later blocked/unreachable operation receives no attendance receipt. Reopening the renderer after reconnect returns to an empty staff form and the previously queued count from the synthetic external bridge. A positive manager PIN opens settings. Exactly one upload result is acknowledged as manager review / not attendance yet. A failed count is explicitly unknown, not zero, and offers a local count-only recheck. One repeated Enter during the held count issues no extra operation; disconnect stays blocked until the queue is verified empty, and the review notice remains visible even after empty. No raw errors or staff data in manager results. Both route cases stop unexpected operations and all nonfixture browser requests.
- 95/95 focused and adjacent Node cases, including unreadable or malformed initial count, read-only successful recovery, and existing mixed, accepted, rejected, already-received, and review outcomes. Kiosk-only TypeScript and standalone production-mode Vite acceptance renderer build passed.
- Genjutsu interaction thesis: a calm navy manager tool should distinguish what was received from what still needs checking, with one clear teal action and no new motion. Existing navy/teal, typography, modal and staff surfaces remain. Matched known-pending captures are byte-identical baseline/candidate at both widths. Two scoped Axe scans returned zero violations; changed control is at least 44px, carries an actual disabled state for assistive technology while held, keeps keyboard focus, and stays inside the viewport with enlarged text. Existing warning/surface contrast is 10.39:1; busy action contrast is 6.20:1. Actual changed compact screenshot was inspected.
- Local baseline/candidate build served via hermetic Chromium static-asset route fulfillment using exactly the built files, Playwright's system Chromium 153 and reduced motion. The simulated bridge persists fixture state across a browser reload, not a native or SQLite restart. No changes to offline authorization, lease semantics, backend acceptance, native Tauri, device installation, user records, staging, or deployment. Not Windows/physical-device acceptance.

Design (b456eae): use the existing Exchange metric-grid reflow and present Accepted without a broken final letter. 8/8 focused Node, 5 browser profiles (two independent runs: 4 buyer/seller/compact Chromium 158, 1 denied Chromium 153) and Expo no-emit exit 0. Inspected actual 390px and 320px/200% proof. The display is intentional; no underlying workflow change. Browser diagnostics under concurrent load were rerun by isolated profile rather than silently excluded.

Final Web no-emit also passed. Optional wider Web editor rerun did not finish after a Chromium renderer crash and is not credited. No real sends, device tests, rollout or merge.
