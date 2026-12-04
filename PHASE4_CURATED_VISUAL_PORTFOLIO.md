# ChemistTasker Phase 4 visual portfolio — working checkpoint

These are matched, synthetic captures of implemented screens, not design concepts. The captures come from different exact wave revisions. Use each wave's source record for claims; this is not a rerun of each screen on the current tree. The source through Wave 18 can be reconstructed from checkpoints through 115. Installed app, camera/kiosk hardware and production behavior are not shown.

| What the user is doing | Before | After | What the visual comparison shows |
|---|---|---|---|
| Staff member clocking in or out, 1280×800 terminal preview | [Before](visual/wave-04/kiosk-1280-before.png) | [After](visual/wave-04/kiosk-1280-after.png) | High-contrast work surface with two clear choices. Timing and system status no longer compete with the code. The PIN pad, confirmation and PIN help fit together. A rendered Tauri bridge fixture is not a signed Windows app, camera or offline test. |
| Anonymous visitor searching public shifts during a read failure, 390px | [Before](visual/wave-11/public/before-error-390.png) | [After](visual/wave-11/public/after-error-390.png) | Browsing starts in the first viewport. The results area describes the problem beside Reload shifts; the existing search stays visible. Public visitor sign-in remains separate from the recovery action. |
| Pharmacist finding booked work, 320px signed-in Web | [Before](visual/wave-18/worker-overview/before/pharmacist-populated-320-light.png) | [After](visual/wave-18/worker-overview/after/pharmacist-populated-320-light.png) | A real next shift replaces the welcome panel as the first useful content. Applications and recommendations are no longer mixed in a counter. Long names wrap; time and state remain readable. [Dark comparison](PHASE4_WAVE_18_WEB_WORKER_OVERVIEW.md). |
| Pharmacist reviewing the roster workspace as a delegated Admin, 320px signed-in Web | [Before](visual/wave-17/web-masthead/320-before.png) | [After](visual/wave-17/web-masthead/320-after.png) | The Admin choice no longer disappears beyond the viewport, and the pharmacy chooser has room. The trade-off is one additional row in this configuration only. [Keyboard and wider-screen checks](PHASE4_WAVE_17_WEB_DUAL_WORKSPACE_MASTHEAD.md). |
| Worker entering availability when saved times cannot load, 390px Expo components rendered on Web | [Before](visual/wave-15/availability/before/composer-error-390.png) | [After](visual/wave-15/availability/after/composer-error-390.png) | The field values remain and the blocker has a specific action beside the disabled Add button, rather than status text far away. Scroll position follows the action area in each capture. Installed Android and iOS keyboard and screen-reader checks are separate. |

## Reading the package

- [Scoped journey closure matrix](PHASE4_CLOSURE_MATRIX.md) and [route inventory](phase4-route-inventory.md) distinguish observed journeys from listed route patterns. A shared implementation does not prove every role or state.
- [Earlier portfolio](PHASE4_VISUAL_BEFORE_AFTER_REGISTER.md), [Wave 4 evidence](PHASE4_WAVE_04_USER_FIRST.md), [Wave 11 evidence](PHASE4_WAVE_11_PREMIUM_SURFACES.md) and [Wave 15 evidence](PHASE4_WAVES_14_15_SUPPORT_TALENT_AVAILABILITY.md) contain exact source, fixture and scoped review details.
- [Native evidence boundary](PHASE4_NATIVE_EXPERIENCE_ACCEPTANCE.md) and [remaining release obligations](acceptance-wave-02/PHASE4_REMAINING_RELEASE_OBLIGATIONS.md) are not waived. Final premium review and ratings require the whole acceptance package and must explain any unresolved gaps.

## Newer comparisons

- [Shift detail, buyer listing and Expo roster recovery](PHASE4_WAVE_19_ROSTER_SHIFT_DETAILS_AND_MARKETPLACE.md), including mobile keyboard work and reviewed synthetic evidence.
- [Dark desktop masthead, before/after](visual/wave-20/masthead/WAVE20_MASTHEAD_DARK_CONTRAST.md), with rendered contrast and unchanged light and phone controls.

## Original, interim and refined brand treatment

[The three revised surfaces](PHASE4_BRAND_VISUAL_COMPARISONS.md) compare the same Owner Dashboard, Worker Dashboard and Pharmacy Hub across all three rendered stages. [The visual acceptance rule](PHASE4_VISUAL_DIRECTION_AND_REVIEW.md) now applies to all remaining route clusters.

[Expo Worker Home, Owner Home and Pharmacy Hub visual comparisons](PHASE4_EXPO_VISUAL_COMPARISONS.md) are actual RNW evidence, not installed devices.

## Wave 25: polish without removing character

- **Expo Hub, photographic community cover, long name, 320 CSS px and simulated 130%:** [matched RNW pair](visual/wave-25/expo-hub/visual/long-320x130-pair.png). The cover and avatar stay. The whole name and professional role now fit, with an extra two lines in this extreme case. [Ordinary 390](visual/wave-25/expo-hub/after/default-390.png) is byte-identical to the baseline. Browser proxy, not installed Android or iOS.
- **Public Next, individual shared shift requiring sign-in, anonymous at 390px:** [before](visual/wave-25/public-share/before/sign-in-needed-390.png) and [after](visual/wave-25/public-share/after/sign-in-needed-390.png). The recovery panel still belongs to the same brand and hierarchy but no longer asks the visitor to try a request that cannot succeed before sign-in. This is not a board redesign. [Exact scope and tests](PHASE4_WAVE25_SHARED_LINK_AND_HUB_AUTHOR.md).

## Wave 30: operational visual hierarchy

[Manager kiosk actual paired visuals](visual/wave-30/kiosk/PHASE4_WAVE30_KIOSK_MANAGER_VISUAL.md) · [Expo My Leave actual paired visuals](visual/wave-30/expo/PHASE4_WAVE30_EXPO_LEAVE_VISUAL.md) · [Independent design verdict and exact combined source](PHASE4_WAVE30_PREMIUM_KIOSK_AND_LEAVE.md). Different visual expressions for manager hardware and individual worker tasks, with original critical facts and unchanged staff/control captures. Kiosk uses a synthetic browser bridge and Expo uses RNW; installed gates remain open.

## Wave 31: a more readable staffed week

[Manager Day by day actual paired visuals](visual/wave-31/roster/PHASE4_WAVE31_DELEGATED_ROSTER_VISUAL.md) and [independent scoped verdict](PHASE4_WAVE31_ROSTER_DAY_VISUAL.md). One exact authorized manager route, both light and dark, with published and Draft roles kept truthful; local Vite fixture, not release proof.

## Wave 32: one unambiguous Staff interaction vocabulary

[Staff Week actual paired visuals](visual/wave-32/roster/PHASE4_WAVE32_STAFF_ROSTER_AFFORDANCES.md) · [Independent verdict and exact integrated proof](PHASE4_WAVE32_STAFF_ROSTER_VISUAL.md). Safe visible actions rather than misleading controls; existing accent vocabulary and permission rules stay. Separate Day view remains pixel-identical in all six matched fixtures.

## Wave 33: readable dark Coverage and accurate status

[Matched actual light/dark Coverage panels](visual/wave-33/coverage/PHASE4_WAVE33_COVERAGE_STATE_AND_GUIDANCE.md) · [Scoping and independent verdict](PHASE4_WAVE33_COVERAGE_VISUAL.md). Dates, shortages and keyboard focus can actually be read without flattening semantic status colour. Synthetic Vite only; no installed or real roster action was executed.

## Wave 34: honest past-shifts recovery with readable keyboard focus

[Initial true-empty and read-error before/after](visual/wave-34/history-initial/PHASE4_WAVE34_WORKER_HISTORY.md) · [Final actual focused render and contrast](visual/wave-34/history-focus/PHASE4_WAVE34_KEYBOARD_FOCUS_CORRECTION.md) · [Exact integrated review](PHASE4_WAVE34_HISTORY_RECOVERY_AND_FOCUS.md). Original successful History and independent Booking outcomes remain. Synthetic route and role only.

### Wave 35 · Operational confidence on Web and Expo

- [390px dark Web availability read failure with keyboard focus](visual/wave-35/web-availability/screens/after-390-dark-outage-keyboard.png), paired with [original false empty](visual/wave-35/web-availability/screens/before-390-dark-outage-settled-bottom.png).
- [390px Expo old invoice list after a failed read](visual/wave-35/expo-invoices/before/failed-refresh-390.png), [clearly last-loaded list after](visual/wave-35/expo-invoices/after/failed-refresh-390.png), then [authoritative current paid invoice after reload](visual/wave-35/expo-invoices/after/recovered-390.png). Synthetic RNW only, no installed assurance.

### Wave 36 · Usable dark calendar and humane focus

- [Three matched dark mini-calendar frames](visual/wave-36/web-availability-calendar/dark-paired-portfolio.png), paired left/right at 320, 390, and 1440. [Light mode](visual/wave-36/web-availability-calendar/light-paired-portfolio.png) preserves the selected violet identity.
- [Expo 320px safe scope loading](visual/wave-36/expo-invoice-focus/after/rotation-pending-320.png) and [390px after the keyboard retry](visual/wave-36/expo-invoice-focus/after/retry-recovered-390.png). Real RNW screenshots, not installed.

### Wave 37 · Landing safely on the right worker timesheet or shift

- [390px dark original Web history link problem](visual/wave-37/web-my-hours/screens/before-390-dark-transient-blocked.png), [direct recovery with real keyboard focus after](visual/wave-37/web-my-hours/screens/after-390-dark-retry-keyboard.png).
- [Expo 390px before failed refresh](visual/wave-37/expo-next-shifts/before/failed-refresh-390.png) and [after truthful last-loaded shift and paused location clock](visual/wave-37/expo-next-shifts/after/failed-refresh-390.png). Synthetic RNW only.

### Wave 38 · Honest candidate counts and keyboard-operable notifications

[Delegated internal Web and Expo inbox actual matched evidence](PHASE4_WAVE38_CANDIDATES_AND_NOTIFICATIONS.md). Healthy presentation retained; only the incomplete candidate read state and actionable keyboard semantics changed.

### Wave 39 · Preserve the draft and distinguish incomplete reads

[Delegated Calendar and Expo saved-contact actual paired evidence](PHASE4_WAVE39_CALENDAR_AND_SAVED_CONTACTS.md). Settled healthy design retained, same-scope retry only; mounted device behavior is not inferred.

### Wave 40 · Calendar site/date coherence and honest leave counts

[Exact independent Web and Expo before/after reports](PHASE4_WAVE40_DELEGATED_CALENDAR_AND_MANAGER_LEAVE.md). No global/native acceptance implied.

### Wave 41 · Owner dates and trustworthy subscription status

[Matched Web and Expo source-scoped before/after evidence](PHASE4_WAVE41_OWNER_CALENDAR_AND_SUBSCRIPTION.md). Existing healthy visuals retained.

### Wave 42 · Pharmacy recovery without guessing clock direction

[Actual paired Web and Expo evidence and exact bounds](PHASE4_WAVE42_PHARMACY_OVERVIEW_AND_CLOCK.md).

### Wave 43 · Preserve known hours and do not guess payment-profile status

[Actual paired Web and Expo proof](PHASE4_WAVE43_CONTRACTED_HOURS_AND_PAYMENT_PROFILE.md), including keyboard recovery and unchanged healthy screens.
