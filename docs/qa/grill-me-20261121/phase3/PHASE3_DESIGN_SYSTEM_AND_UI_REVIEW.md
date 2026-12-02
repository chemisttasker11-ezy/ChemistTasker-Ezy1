# Phase 3 rendered Web and UI review

## Scope and exact evidence

[Hosted browser verification for draft PR #283](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46772219140) checked out `6c8cec4ad508867e355b7a196937bfc8fc5f5ee7`. From actual job logs: Vite Playwright reported 243 passed and 38 skipped; the separate live Next login/cross-origin job reported 22 passed and one skipped, then one cross-origin browser case passed. The Windows appearance diagnostic JSON recorded 24 expected results, no unexpected outcomes. These are distinct jobs and scopes, not a sum or certification of all supported roles, dates, states or native apps. The local full seeded run on the same tree failed amid renderer crashes; ordinary hosted Playwright and live Next login are not equivalent to the complete seeded cross-role suite.

| Inspected surface | Observed | Open or next fix |
|---|---|---|
| Vite Shift Centre Community Browse, 390 px light | Actual screenshot `shift-filters-light-390-actual.png` shows all top-level tabs and wrapping secondary controls inside the viewport. The primary selected state is clear. With 0 opportunities, a page-1 control and “No shifts match your search” followed by “Reset filters” are shown. | Reproduce in true initial no-filter state and filtered zero-results state. Distinguish the two with useful copy and show reset only when it can act; do not automatically renew visual baselines. |
| Vite Shift Centre Community Browse, 1440 px dark | Actual screenshot `shift-filters-dark-1440-actual.png` shows visible pharmacy scope and filter pane, legible selected tabs and consistent dark card boundaries. The empty message again suggests filter changes with no selected filter and shows page 1. | Keep established theme/structure; correct the zero-result semantics and unnecessary affordance. Verify light/dark counterparts and keyboard/screen-reader behavior before a full verdict. |
| Vite/Expo offer acceptance | Targeted rendered Vite and mounted both clients cover the private, fresh overlap advisory, no reservation claim, explicit continuation and pinned reviewed offer. | Installed Expo, actual signed-in role mounts and ten-state completion remain open. |
| Vite/Expo manager leave | Targeted Chromium and mounted tests cover decision permission-loss removing stale requests, balance and action. | Installed native, further role scopes and real access-change journeys remain open. |

The Shift Centre views above are actual candidate image files from the evidence-only proposed snapshot artifact 15552672210, not the updated baseline files beside them. Appearance artifact 15553107007 contains reference receipts and the diagnostic result; captures and generated references are not approval to update the repository baselines. This review covers the two visual states identified, not the entire route inventory or accessibility certification.

## Local Shift Centre correction

Independently inspected the six rendered Linux Chromium candidate images: light and dark at 390 and 1440 px, plus phone filter drawer and filtered zero results. Before, the phone drawer trigger was hidden by the parent tab configuration, initial empty copied a filter failure, and pagination appeared with nowhere to go. The new candidate shows a readable “No open shifts right now” with no ineffective reset or page arrows; filtered zero shows one actionable reset. Phone filters use an explicit reachable button and existing drawer, and the dark and light desktop alignment is retained. Vite rendered regressions 6/6 and Expo mounted regressions 19/19 passed; platform typechecks passed. The existing Windows baselines remain unchanged pending individual review of four fresh hosted candidate captures. No claim of installed Expo or complete role/state visual acceptance.

### Additional rendered scopes on published `6c8cec4`

Actual Vite Playwright attachment images in artifact 15553256330:

- **Worker leave, phone:** confirmed zero annual hours is displayed distinctly from a personal opening balance that has not been recorded. History expands without implying there are leave requests. This is a synthetic worker view, not a payroll/entitlement policy verdict.
- **Manager leave, phone, insufficient balance:** the approval button is visibly disabled, shows the requested vs available hours and preserves the staffing caveat. A refresh action remains. The footer is fixed while the longer callout is scrollable; larger-text and keyboard testing remains.
- **Personal calendar, 390 px:** privacy copy says only start/end times are stored, no personal event titles or calendar names, and a clash does not cancel confirmed work. The rendered date uses ambiguous US order in the hosted browser and the singular overlap copy is incorrect. A narrow AU locale fix is in local QA without changing the user's display timezone or the import contract.
- **FT/PT posting purchase recovery, phone:** the image explicitly distinguishes a saved checkout from confirmed payment and displays retained details, a status-check action and the secure payment control. The dense page also shows the start of a separate editable draft; verify that users can distinguish those two records before broader UX sign-off. No payment-provider result is inferred.

### Local leave display follow-up

The recorded phone images used ambiguous numeric January dates under a US browser locale and showed “1 hours.” Vite and Expo now display the audit time with an unambiguous Australian date in the existing local timezone (including seconds and the short zone) and apply the singular only to the known hours unit. Mounted controls retain precise decimal quantities, approval and permissions. Re-inspected worker and manager phone captures; seven real Chromium, 28 mounted Web/Expo and 13 shared tests passed. No server entitlement calculation or stored timestamp changed.

### Public Marketplace report keyboard workflow

The listing report action remains a stable disclosure. Opening it focuses the labelled reason; Escape or Cancel clears only an unsent draft and returns focus to the trigger. An in-flight report cannot be canceled or duplicated. A receipt or terminal uncertainty remains visible and receives focus without changing server permission, enquiry, or report-retry behaviour.

The two new mounted regressions failed with the original controls; all 19 passed afterward, and an independent Next typecheck and review passed. Actual isolated Next/Chromium exercised anonymous 390px and signed-in 1440px listings: keyboard open, focus, Escape, clear-on-reopen, explicit cancel without a request, then one report with a focused opaque receipt. Reports used a loopback HTTP fixture; no third-party requests or real listings were used. Screenshot inspection and a viewport assertion found no horizontal overflow or obscured form in those cases. This does not certify mobile Safari, zoom/scaling, deployed moderation, or all public error states.

### Write for the person using the screen

Owner direction, 2 December 2026: use short, human language across ChemistTasker. Tell the person what is happening, what it means for them, and the one useful next step, if any. Use familiar labels they can find. Do not expose internal workflow stages, implementation terms or raw technical errors unless a support audience needs them. Keep exact legal, payment, safety and consent meaning; plain language does not remove those distinctions. Review this in rendered Web and mobile states, including empty, unavailable, error, saved, and next-step descriptions.

### Windows Shift Centre empty-state references (2 December 2026)

The owner approved the four Shift Centre layouts with revised wording. Independently reviewed the revised Windows Chromium renders: light/dark at 390 × 960 and 1440 × 960. The headline is “No open shifts right now” and the body is “Set your availability and turn on notifications to hear about new shifts.” The body wraps on the phone and fits on one line on desktop. No filter or navigation behavior is changed by adopting the references.

- Source: `7ce461fb9e19d5794f1f1a7a001246f83271be9b`; [capture job](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46814973207/job/143234238850); artifact `15573671739`; archive SHA-256 `825b0bd379c97f25d6e2395285284bdbeca9c85b21095f6f15397b0590c61c25`.
- The original strict [comparison job](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46814973207/job/143234238759) passed 20 views and failed only these four against the older references (diagnostics artifact `15573274083`, archive SHA-256 `751f30c646f06b938226ebc36e6409686832cdc26393f2ccfdab12f373dd7ae4`). Comparing the strict job's four actual images to the reviewed proposal with the existing pixel comparator showed zero differences in each. The old proposal `15570415870` contained superseded wording and was not adopted.
- `scripts/apply-reviewed-shift-empty-appearance.mjs` pins the four PNGs and applies them after the historical leave reference reconstruction. All other references, comparator, masks, thresholds and functional assertions are unchanged. Exact integrated 24-view Windows acceptance remains pending the strict hosted comparison. These images are responsive Web evidence, not installed Expo acceptance.

### Expo worker Confirmed shifts: read failure and recovery

A mounted failed self-list request reproduced raw transport detail on the worker's Confirmed page. The page now says “Could not load confirmed shifts” and “Try again to check your confirmed shifts.” The existing Try again action reloads only the worker's list. If pull-to-refresh fails, already displayed bookings remain and a short notice says “Could not refresh your confirmed shifts.” No booking/financial action or permission changes. Independent mounted checks passed including initial failure, retry success, exact self-request count and cached refresh failure; installed appearance is unverified.

After adoption at `4d5fb7a0c446da2816b69cf21341165d8f41613a`, the unchanged [strict Windows comparison](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46820865972/job/143253945975) passed all 24 views, with no skips or flaky passes. Diagnostic artifact `15576215025` matched SHA-256 `13812360b17781f71cb5b9fb53106ea91344c0b0f05f5f00cbfb93cd1eeb3251`; the underlying JSON records all 24 expected cases, no other outcome. This exact revision record is not a later revision or native sign-off.

### Vite pharmacy switching in Attendance approvals

The pharmacy picker has an accessible name. Switching sites immediately clears the prior venue's private rows and approval/clock dialogs. A failed load offers Try again for the currently selected site; a replaced browser session asks the manager to reload rather than leaving inactive buttons on stale data. Success text says what happened to the person's hours or clock time without describing backend steps. Actual Chromium verified the second pharmacy's worker and approval dialog remain correct after the prior response arrives.
