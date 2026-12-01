# Phase 1 — calendar and affected Web/Expo parity

Date: 2026-12-01. Base: `d8c6bcda76de4ff9aabca0fa92aa9e2329abefd1` (PR #281).
Lane: `grill/phase1-calendar-20261201`.

This is the scoped implementation and Light Senior evidence for Priority C. It is not the Full Senior release gate. The GPS attendance and permanent profile QR implementations have separate lane reports. No owner policy decision, payment setting, production configuration, deployment or merge is activated here.

## Findings and changes

### C1 — one Talent Board with compatible saved links

The pharmacist and other-staff `/interests` routes still rendered the old Coming Soon page, while `/talent-board` already contained the working native board. `useWorkerShell` also exposed both destinations. Web routes in `frontend_web/src/main.tsx` use the shared Talent Board for the legacy destination.

Both native legacy routes now redirect to their own role's canonical Talent Board, preserving query parameters. Their layout title is Talent Board. The duplicate Interests item is removed, while Talent Board, Publish availability, memberships and the existing work/account tools remain available. The canonical native role wrappers now recognize `compose=1`, `publish_availability=1` and `pitch=1` so a saved publishing link still opens the existing editor. Values other than `1` leave ordinary browsing closed. The existing separate Explorer profile-interests onboarding page is unchanged.

The new `legacy-interests-routing.test.cjs` executes the production routes and navigation hook. It checks role-correct redirects, unchanged parameters, all three publishing flags, ordinary browsing and the retained tools. The old routes remain addressable; there is no duplicate product page or new publishing system.

### C2 — truthful private calendar state and permission recovery

The underlying personal calendar link already contained the main consent, reconciliation and privacy protections. Two screen-level gaps remained:

1. Reopening an enabled link did not fetch existing private busy intervals or conflict counts. It could show an empty state even though import had already succeeded.
2. Returning from device settings did not recheck calendar permission. The page could continue to display enabled controls after access had been revoked.

`PersonalCalendarScreen` now reads the existing backend busy/work state when an enabled link is opened with permission. It distinguishes a successful empty read from a read that has not succeeded. A failed refresh keeps the last displayed intervals, exposes the error, and does not claim full synchronization success. A successful retry restores the current data.

On foreground return, the screen checks existing permission without prompting, reloads the calendar choices and preserves the unsaved checkbox choices. Revocation hides device calendar choices, disables sync/save and clearly says that synchronization is paused. Request sequencing and the existing account/session guard reject obsolete asynchronous reads. No background delivery promise is introduced.

The expanded screen tests execute the real component with controlled native/network adapters. They cover reopening, read failure, retry, permission revocation, permission restoration without another prompt, unsaved choices, and account changes during pending work. All original assertions remain.

#### Calendar source verification

Reviewed `frontend_mobile/features/personalCalendar/{model,storage,engine,device,runtime}.ts`, the screen/gate, `backend/workforce/personal_calendar.py`, `backend/talent/personal_calendar.py`, and their existing tests. These remain the canonical implementations. The source and existing behavioral tests establish:

| Requirement | Existing implementation and evidence retained |
| --- | --- |
| Explicit consent | Native permission is requested only from the consent action. Export/import switches and calendar selection are independent. Web and signed-out rendering do not initialize the native adapter. |
| Own work only | The backend supplies the authenticated worker's confirmed bookings and published personal roster occurrences; canceled/unpublished/ineligible work is excluded. Export uses its own managed calendar and source markers. |
| Reconciliation | Existing engine tests cover stable occurrence identity, changed/missing work, duplicate cleanup, lost native create responses, retry, partial failure and tombstoned cleanup. |
| Private busy import | Selected personal calendars contribute occurrence start/end times only. Event titles, notes, attendees, locations and calendar names are excluded from the upload. Manual availability and confirmed work are not rewritten. |
| Recurrence and time zones | The native adapter consumes OS-expanded event occurrences. Existing model/backend tests cover recurring occurrences, all-day boundaries, overnight work and Australia/Sydney daylight-saving boundaries. |
| Account safety | Existing source-scoped storage, session generation checks and sign-out/disabled-link cleanup prevent an old account's callbacks or managed events from being adopted by the next account. Offline/permission-denied cleanup retains a tombstone for a later safe retry. |
| Separate calendars | The personal link remains separate from the pharmacy communication calendar. Colleagues, birthdays, work notes and pay are not exported. This preserves GM-23-25/Decision 54 and the associated GM-23-18/GM-23-24 access boundaries. |

The installed dependency is `expo-calendar` 58.0.6. Its actual native source was inspected: Android event listing uses `CalendarContract.Instances` occurrence boundaries, and iOS uses EventKit's occurrence query under full-access permission. The adapter uses the installed SDK's read/write calendar permission APIs. The official API reference is <https://docs.expo.dev/versions/latest/sdk/calendar/>. No dependency upgrade was needed.

Native provider behavior still needs the joined Android/iOS installed-device acceptance pass. Automated adapter/component tests and native source inspection are not evidence that an actual phone's permission dialog, cloud calendar provider, recurrence expansion or account handoff has been exercised in this lane.

### C3 — membership review races on the existing approval path

The existing pharmacy membership panels are the approval destination used by both ordinary applications and the new QR entry path. They had concrete stale-scope gaps: an old pharmacy's list/review could survive a switch; a pending review save could continue to approval after an account, authority or application change; and rapid taps could dispatch duplicate mutations.

`MembershipApplicationsPanel` and `MembershipApplicationReviewDialog` now bind their private state and retained handlers to the account/session, pharmacy, membership authority and application scope. The keyed inner view removes the old private form during the new render. A live scope guard also blocks old callbacks before passive cleanup runs. Reads are sequenced, mutations have a synchronous single-flight guard, and later completions cannot notify or refresh a replacement scope. An application-list failure has an explicit retry action. A returned review identity must match the selected application and pharmacy before approval can continue.

Payroll award previews are bound to the application/classification/employment/date/pay-basis query. A changed input immediately makes the previous preview ineligible during render; approval waits for the current preview. This closes the interval before the next effect starts as well as the network wait. Existing employment/payment readiness checks remain intact. Manual invitation links, application/review/approve/reject APIs and their policy rules are retained.

`membership-review-scope.test.cjs` exercises the production panel/dialog with deferred service replies. It includes a successful favourite approval, double taps, pharmacy switches, retained old handlers, delayed reads/errors, account/session/authority changes before passive cleanup, different application identities, mismatched server responses, draft-preserving retry and stale award preview rejection. It checks emitted service requests and callbacks as well as rendered controls.

#### Other affected journey review

| Journey | Scope reviewed and targeted checks | Outcome |
| --- | --- | --- |
| Posting purchase | Shared purchase controller plus web/native adapters, current purchase lookup before resumption, policy/account scope, provider recovery and external URL validation; `posting-purchase-clients.test.cjs`. | Existing targeted assertions pass. No price, subscription or posting policy activated. |
| Leave and balances | Worker/manager presentation, exact quantities, unknown versus zero, estimate authority and approval scope; `leave-balance-presentation.test.cjs`, `leave-pay-treatment.test.cjs`. | Existing targeted assertions pass. Leave authority/accrual/enforcement remain owner decisions. |
| Cancellations and disputes | Existing shared cancellation flow, request/review/outcome actions, evidence/note separation, invoice/replacement destinations and stale scope; `booking-cancellations.test.cjs`. | Existing targeted assertions pass. Canonical cancellation/settlement domains retained. |
| Memberships and favourites | Existing review destination and source above; new scope tests. | Concrete races fixed here; QR creation/resolution has separate lane evidence. |
| Calendar and roster entry points | Personal-calendar model/runtime/screen/plugin tests and `parity-p2-navigation.test.cjs`. | Concrete private-calendar and legacy-link gaps fixed here; no communication-calendar export introduced. |
| Attendance and timesheets | Existing `m4-attendance.test.cjs` and `timesheets-entry-scope.test.cjs`. | Existing entry/account/canonical session assertions pass. New optional GPS proof is reviewed in its own lane. |
| Notifications and deep links | Existing `m4-notifications.test.cjs` including targeted recipient/deep-link handling. | Targeted assertions pass; this is not certification of every notification or all 18 milestones. |

## Verification record

Commands run with `NODE_PATH` removed so runtime-global packages cannot shadow the repository's installed dependencies. No assertion was weakened or deleted; no source test was skipped, disabled or marked TODO.

| Check | Result |
| --- | --- |
| Legacy Interests + personal-calendar model/runtime/screen/plugin suite | 63 tests passed, 0 failed, 0 skipped. |
| Changed routing/screen + new membership-scope suite | 35 tests passed, 0 failed, 0 skipped. |
| Affected purchase/leave/cancellation/navigation/attendance/timesheet/notification suites | 139 tests passed, 0 failed, 0 skipped. |
| Mobile `tsc --noEmit` | Passed after the calendar and membership changes. |
| ESLint on changed production TS/TSX | 0 errors; 8 warnings: render-time scope refs, existing state-loading effects, and two pre-existing unused layout imports. No rule configuration or suppression added. |
| `git diff --check` | Passed. |
| Existing PostgreSQL personal-calendar/migration/logout tests | 30 tests passed on PostgreSQL 16.14 through the real migration graph, with fsync ON. Expected synthetic failure/constraint negative controls logged and passed. |

The first and second suite rows overlap on routing/screen tests; the counts are separate command results, not a combined unique-test total.

Positive/negative control: the same 35 changed/new tests were executed with only their production imports restored in memory from base `d8c6bcda`, leaving the working tree and assertions unchanged. The base yielded 11 passes and 24 failures, with no missing mock/module/type error. The fixed source yields 35 passes. This demonstrates that the added assertions detect the previous product behavior, including duplicate approval dispatch and private/stale UI state, rather than merely recognizing the new implementation.

Representative commands from the repository root:

```sh
env -u NODE_PATH node --test frontend_mobile/scripts/legacy-interests-routing.test.cjs frontend_mobile/scripts/personal-calendar-screen.test.cjs frontend_mobile/scripts/membership-review-scope.test.cjs
env -u NODE_PATH node --test frontend_mobile/scripts/posting-purchase-clients.test.cjs frontend_mobile/scripts/leave-balance-presentation.test.cjs frontend_mobile/scripts/leave-pay-treatment.test.cjs frontend_mobile/scripts/booking-cancellations.test.cjs frontend_mobile/scripts/parity-p2-navigation.test.cjs frontend_mobile/scripts/m4-attendance.test.cjs frontend_mobile/scripts/timesheets-entry-scope.test.cjs frontend_mobile/scripts/m4-notifications.test.cjs
```

PostgreSQL targets: `talent.test_personal_calendar talent.test_personal_calendar_migrations users.test_calendar_logout --settings=core.postgres_test_settings --noinput --keepdb`. The local runner starts PostgreSQL and Django inside one network namespace, uses an isolated database and fsync ON, and always shuts down its own server. The earlier attempt against a server in another tool namespace failed to connect; it is not test evidence.

## Deferred joined acceptance and owner decisions

The Full Senior gate remains Phase 3. The joined acceptance still needs installed Android/iOS journeys and screenshots, real OS permission revocation/restoration, representative calendar provider/recurrence checks, end-to-end QR review and GPS attendance, provider purchase return/recovery, and role/page visual/accessibility verification. No hardware acceptance or universal Web/Expo parity completion is asserted by this report.

The six owner decisions remain unchanged: proprietor verification enforcement, regional audiences/escalation, minimum locum rate, subscriber locum fee schedule, full-time/part-time upfront posting economics, and leave authority/accrual/enforcement. This lane adds no numeric defaults or activation flags for them. The exact consolidated owner card is being recovered by the coordinating lane from the supplied historical reference; this report does not substitute new interpretations for that card.
