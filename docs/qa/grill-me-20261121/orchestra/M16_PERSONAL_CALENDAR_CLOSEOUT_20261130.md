# M16 personal calendar implementation and acceptance record

Date: 30 November 2026. Scope: isolated Package C engineering; no production operations or final release approval.

## Authority and architecture

- Original owner answer **326 / GM-23-25**, `codex-handover/research/answers-all-379.txt`: Android and iOS calendars linked both ways; the pharmacy communication calendar must never be linked.
- `codex-handover/plan/GRILL_FINAL_PLAN_2026-11-26.md`, section 3 **decision 54**, confirmed by the owner 29 November: own booked and rostered work out; explicitly enabled personal busy time into unavailable blocks, both at launch. M16 follows M11 and precedes M17.
- `OWNER_ANSWER_TRACE_261_379_20261130.md` answer 326 and `CALENDAR_CLOSEOUT_20261130.md` / `CALENDAR_UI_CLOSEOUT_20261130.md` separate M11 pharmacy communication scope from M16 personal work. `M12_CONFIRMED_AVAILABILITY_20261130.md` and the dates-off implementation own manually maintained availability.
- The current owner instruction authorizes isolated Package C development despite the historical C HOLD. It does not authorize changing the active A/B branches, main merge, live provider operations, or declaring all milestones accepted.

The server's private busy-time records belong to `talent`. The work projection belongs to `workforce`, reuses the canonical assignment occurrence and approved-leave services, and is injected through the foundation composition root. No new booking, payment, notification, or communication-calendar engine is introduced. Native and authenticated Vite clients use the named shared-core `personalCalendar` operations. The public Next website does not acquire access to native or private account calendar records.

## Implemented behavior

### Outbound own work

`workforce/personal_calendar.py` projects only the current worker's accepted posted-booking assignments or published/archived ordinary staff roster assignments. It excludes released/cancelled assignments, unpublished work, unaccepted offers, colleagues and unrelated pharmacy content. The occurrence service preserves booked timezone/date/time snapshots. Overnight and multi-day occurrences are represented as absolute instants. Approved leave subtracts ordinary roster intervals; keys use the persisted assignment and leave boundaries, so a leading segment disappearing does not rename a surviving segment.

The endpoint returns a complete explicitly bounded own-account snapshot. Invalid occurrences fail the snapshot before native deletion. It contains stable keys, work kind, timezone, start/end and a private conflict boolean. It does not return pharmacy events, birthdays, private work notes, colleague data, financial details or personal calendar event text.

The mobile engine exports a rolling seven previous days and 180 future days into an account-scoped managed calendar. Each event has a stable opaque managed marker and generic work title, without location, alarms or recurrence. A saved recovery window and event ledger discover a native create whose response was lost, deduplicate it, reconcile changes and remove cancelled/obsolete occurrences. The ledger handles prior events outside the current window. Reconciliation validates account, completeness, bounds, identifiers and positive intervals before mutation.

Native event updates and removal reload the event and check its exact marker and non-recurring status. A recycled native event ID cannot overwrite or delete personal content. Independent Light Review also found that a recycled calendar ID could select an unrelated calendar. The correction checks the full random scope UUID in the local managed-calendar title, visibility and write access both during selection and again after the asynchronous create lookup; regression tests include unchanged personal-calendar negative controls and managed-calendar positive controls. No automatic golden screenshot update was made.

### Inbound private busy time

The user separately enables busy-time import and selects device calendars after granting full calendar permission. Only visible selected calendars are read. OS recurrence expansion supplies occurrences. Free and cancelled entries, and all ChemistTasker managed work entries, are excluded. Android all-day UTC provider dates are resolved to the calendar's civil timezone, including daylight-saving changes. Intervals are clipped, sorted and merged locally. Calendar titles, event titles, descriptions, location, attendees, recurrence definitions and provider event IDs are not sent to the server.

The authenticated API accepts only UTC-offset start/end intervals and a bounded snapshot; unknown metadata fields are rejected. Imported records are separate from manual availability and pharmacy dates-off. Canonical talent matching honors overlaps; canonical roster validation returns a generic availability conflict. A conflict does not cancel confirmed work. Vite and Expo display the current user's own imported times and conflict notices; manager-facing behavior does not disclose the personal reason or calendar details.

### Consent, retries and account/device isolation

Server writes lock the fresh user and per-device consent row in a transaction. Explicit consent UUIDs, expected previous consent and monotonically increasing snapshot sequences reject stale requests. Equal-sequence identical retries are safe; conflicting reuse is rejected. Revocation tombstones the consent and deletes only that device's imported intervals. Global lifecycle revocation removes all device imports. Tests exercise real PostgreSQL duplicate/revoke ordering and preserve manual availability.

The native device UUID is held in SecureStore with `WHEN_UNLOCKED_THIS_DEVICE_ONLY`; Android's existing SecureStore config plugin excludes it from backup. A manifest restored onto a different device is disabled and needs fresh consent, avoiding reuse of another phone's provider IDs. Local manifests hold only opaque identifiers, consent state and recovery bookkeeping, not personal event content or interval snapshots.

Session generation and per-account calendar epochs fence in-flight work. Logout and account switch invalidate synchronously and clean only the departing account's marked events. Serialized storage and a pending-stop barrier prevent fast re-login from racing the previous account cleanup. A native create that finishes after invalidation removes that exact marked event. Offline disconnect persists a disabled tombstone before network calls; remote busy removal retries when that account reconnects. Permission denial preserves cleanup bookkeeping and explains how to restore permission or remove the managed calendar manually.

**Integration dependency:** native logout passes `calendarDeviceId` through the existing canonical logout flow. At this isolated lane's original A+B checkpoint the shared logout serializer did not forward it; root/M13 owns the additive `calendar_device_id` transport and authenticated-refresh-subject callback. Do not claim server logout cleanup complete from the native slice alone. The server callbacks are `revoke_personal_calendar_device(user, device_id)` and `revoke_personal_calendars(user)`. M13 must bind pause, deletion request and final anonymization to the global callback. Connect and sync reject non-ACTIVE `account_lifecycle` state after taking the fresh user lock; absent pre-M13 lifecycle defaults to ACTIVE.

## Native capabilities and user interface

The repository uses Expo SDK 58. The compatible locked packages are `expo-calendar` 58.0.8 and `expo-crypto` 58.0.9. The adapter uses the current SDK's calendar/event classes, `listEvents` and explicit full-access permission APIs, rather than deprecated wrappers. The config plugin declares iOS full calendar access and Android READ/WRITE_CALENDAR, with reminders disabled. Adding native modules increments `runtimeVersion` to **1.1.2** and requires a new development/store binary; no OTA or store deployment was performed.

Automatic synchronization runs when the opted-in app opens, resumes, reconnects, and every five minutes while active. It does not claim guaranteed synchronization while terminated or suspended. Manual synchronize/disconnect controls and error/retry states are available in the Personal calendar screen, reached from mobile settings and worker availability. Loading, empty, offline, permission-denied, validation, success and account-switch states have production component tests. Vite availability has a read-only private busy panel with loading/error/empty/refresh/conflict states. Browser handoff is not needed for a device permission; the web panel directs the user to the Android/iPhone app.

Official capability references, checked against the installed package source:

- https://docs.expo.dev/versions/latest/sdk/calendar/
- https://docs.expo.dev/guides/sdk-libraries-migration/calendar/
- https://developer.android.com/identity/providers/calendar-provider
- https://developer.apple.com/documentation/eventkit/accessing-calendar-using-eventkit-and-eventkitui
- https://docs.expo.dev/versions/latest/sdk/securestore/

## Source, migration and local evidence

The backend implementation is commit **363f4cda984492b058287e3e3b60a159aced0423**, based on published **5202032c571aa193499dc800393bce617e1d2dca**. Root independently reviewed it and merged the actual commit with ancestry intact. The client, migration-regression and review correction are the implementation commit containing this document. The subsequent frozen-source evidence records its exact SHA; root's acceptance register records the integrated/published candidate separately.

`talent/0016_personal_calendar` adds two independent tables and constraints. The isolated branch initially depends on talent0014. Root reconciles this unpublished migration after M13's talent0015 without editing released migration history. The migration test forwards, reverses, and reapplies the new schema with a synthetic manual availability record, checks that record unchanged, and restores the graph's original leaves. Real PostgreSQL constraint tests verify positive intervals and unique device identity.

Before the final frozen client commit, these non-additive local cohorts passed:

| Evidence | Scope and result |
| --- | --- |
| `m16-backend-third.log` | 75 tests passed, no skips: M16 backend, pharmacy unavailability and required shift/holiday/award regression cohorts. Base SHA plus dirty-source fingerprint recorded; unchanged throughout run. |
| `m16-backend-migrations.log` | 39 tests passed, no skips: 23 M16 backend tests, reversible migration test and 15 architecture/foundation contracts. Backend SHA 363f4cda plus dirty fingerprint; unchanged. Overlaps the previous cohort. |
| `m16-native-regression-first.log` | 77 tests passed at that checkpoint: production engine/storage/native provider adapters and existing authentication regressions. Later provider-ID review adds coverage. Synthetic provider boundary, not hardware. |
| `m16-native-screen-third.log` / `m16-native-screen-fourth.log` | Existing availability editor regressions plus production calendar screen and foreground gate tests. Later run: 10 calendar component tests passed. Cohorts overlap; do not sum. |
| `m16-native-runtime-review.log` | 16 production storage/native adapter tests passed, including reused calendar ID correction. |
| `m16-config-web-component.log` | Real installed calendar config-plugin compilation plus three Vite component tests passed. |
| Shared-core build and selected Vitest | Build passed; 28 tests passed across personal-calendar wire and complete runtime-export ownership contracts. New operation explicitly added to the ownership manifest; original gate retained. |
| `m16-web-types-final.log`, `m16-web-build-final.log`, `m16-mobile-types-final2.log` | Vite TypeScript, Vite production build and Expo TypeScript passed. Vite reports its existing large-chunk warning. Final frozen-source reruns supersede where changed. |

Raw logs are retained in `/workspace/scratch/edcae5380c29/evidence`; root publishes selected immutable evidence and its source map. Earlier failed attempts are preserved: the first backend run exposed strict serializer error shape and invalid published-roster fixtures; the second exposed a test's hardcoded UTC+10/Sydney daylight-saving mismatch. The serializer was fixed and fixtures corrected with meaningful controls. Initial screen harness import/whitespace issues and the first optional-user-ID TypeScript error are also retained. No permission, financial or architecture gate was relaxed to obtain a pass.

Reproducible focused commands from the repository root:

```sh
npm --prefix shared-core run build
npm --prefix shared-core run test:ci -- src/domains/talent/personalCalendar.test.ts src/domains/domainContracts.test.ts
node --test frontend_mobile/scripts/personal-calendar*.test.cjs
node --test frontend_mobile/scripts/auth-startup.test.cjs frontend_mobile/scripts/gm01-auth-clients.test.cjs frontend_mobile/scripts/availability-unsaved-guard.test.cjs
node --test frontend_web/scripts/personal-calendar-busy.test.mjs
npm --prefix frontend_web run build
python scripts/module_import_graph.py --check --check-baseline
node scripts/audit-architecture-boundaries.mjs
SHARED_CORE_AUDIT_BASE=5202032c571aa193499dc800393bce617e1d2dca node scripts/audit-shared-core-boundary.mjs --strict
```

PostgreSQL runs use the orchestra's isolated PG16 runner with durability enabled. Label sets and exact source/delta hashes are in the immutable logs; they are not SQLite concurrency claims or hosted CI claims. Final client checks are rerun against the committed SHA before handing the slice to root.

## Outstanding acceptance, without a release-readiness claim

1. Reconcile with the final A+B source and M13 lifecycle/logout callbacks. Run the integrated migration graph and exact-head hosted CI, including the new targeted suites. M8's canonical cancellation uses the existing `cover_released_at` inactive marker already excluded by this work feed.
2. Run the added `frontend_web/e2e/frontend-personal-calendar.spec.mjs` on an installed browser and inspect actual desktop/mobile screenshots. This environment has no usable Chromium binary; download was blocked. No browser screenshots were inspected or accepted for this new UI.
3. Run Android and iOS development/simulator builds. Full Expo config introspection is blocked by missing `GoogleService-Info.plist`; the separate real calendar-plugin introspection passes and does not substitute for a full native build. No emulator, Xcode or physical device is present here.
4. On a real Android phone and iPhone, test initial grant/deny/full-vs-write-only access, recurring/all-day/DST events, work edits/cancellation, provider ID changes, killed-app recovery, permission withdrawal, offline disconnect/reconnect, logout/rapid account switching, device backup restore, and larger text/screen-reader layouts. Verify supported account calendar sources and privacy declarations in the final store build. These are separate mandatory device/provider evidence, not completed component tests.
5. Freeze one integrated cumulative candidate and perform the full established Full Senior Package Testing handbook across all 18 milestones and all owner answers. M16 isolated engineering evidence is not that package acceptance, production readiness, deployment approval, or a claim of operating-system background guarantees.
