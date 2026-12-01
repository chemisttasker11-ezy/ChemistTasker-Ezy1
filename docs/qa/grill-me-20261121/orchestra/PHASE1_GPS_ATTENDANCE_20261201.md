# Phase 1 — optional locum location attendance

Date: 1 December 2026 (Australia/Brisbane).

## Scope and requirement trace

This implements the actual optional clock-in and clock-out path requested by **GM-08-Q03** and **GM15-13**, using the existing attendance ledger. The preceding `WorkerShiftEvidence` location stamp remains private offline evidence and still does not create an attendance session. Its original assertions remain unchanged.

The implementation checkpoint is `f653d21d` with the additive pharmacy-timezone projection in the commit containing this report. Root integrates this lane with the Expo screen, QR and calendar lanes into draft PR #281. This lane has not pushed, merged, deployed or activated a production policy.

| Requirement | Implementation |
| --- | --- |
| Actual own confirmed locum booking | `location_service.py` obtains the assignment from the current authenticated worker and derives its pharmacy and accepted occurrence. Staff rosters, released/cancelled/unpublished work and unconfirmed offers are rejected using the existing assignment eligibility rule. |
| Server-validated location | `location_presence.py` checks finite coordinate bounds, pharmacy coordinates, accuracy, fix age, simulated-device indicator and distance. Client verification flags and unrelated identifiers are rejected by strict serializers. |
| Clock-in, clock-out and breaks | `transitions.clock_in/clock_out` accept only an in-process server-verified proof. Existing `AttendanceSession`, immutable `AttendanceEvent`, open-session constraint, breaks, opposite-action confirmation, notes, correction and timesheet machinery remain authoritative. |
| Replay and concurrency | A signed, short-lived challenge binds the account, assignment, current booking/coordinates, action and observed session. The nonce can produce one receipt. An exact successful request replays its original event, including after expiry or a later session, while changed request payloads are rejected. Real PostgreSQL tests exercise concurrent duplicate requests and release during a lock wait. |
| Worker attendance history | The private status endpoint returns the worker's own recent canonical timelines, including manager corrections and `MOBILE_GPS` provenance. The assignment and history rows include canonical pharmacy IANA timezone for border-work display. |
| Existing alternatives | QR and PIN transitions and private offline evidence keep their existing public APIs and tests. No invoice, fee or payment eligibility rule is changed; recorded attendance is still optional. |

## API and architecture

Three authenticated, non-cacheable endpoints live under the attendance domain:

- `GET /api/v1/attendance/worker/location-status/`, optionally with one `assignment_id`.
- `POST /api/v1/attendance/worker/location-challenge/` with assignment, action and optional observed session.
- `POST /api/v1/attendance/worker/location-clock/` with the challenge, request UUID and one foreground fix.

Shared Core owns `LocationAttendance*` types and the named operations `attendance.getLocationStatus`, `attendance.createLocationChallenge` and `attendance.clockByLocation`. Expo is the product entry point. A server API cannot prove which binary collected a request merely from a client platform label.

Mutating operations follow the established booking order: Shift, pharmacy, source offer, worker, slot, assignment, then attendance session. Current account and assignment authority is reread after waits. User, pharmacy and assignment locks use `NO KEY UPDATE` where appropriate so unrelated foreign-key insertions, including offline attendance evidence, can coexist. The canonical online-worker lock and database one-open-session invariant remain intact.

Migration `attendance.0011_location_clock_receipt` adds the `MOBILE_GPS` source and a supporting receipt. It does not create a second attendance engine. Receipts retain only the request digest, opaque challenge nonce, canonical event reference and derived accuracy/distance/time/policy evidence. Raw coordinates and signed challenges are not stored. The existing private phone-evidence account-erasure hook removes these supplementary receipts while retaining canonical attendance history. No new retention duration is invented.

The independent calendar/parity reviewer inspected serializers, scope, lock order, challenge/proof binding, replay, erasure, timezone projection and both PostgreSQL race tests and reported no blocking finding. Root independently reviewed the proposed contract and integrates the completed source.

## Configuration and realistic verification limits

The owner answers authorize optional location attendance but contain no approved numeric radius, GPS accuracy or freshness limits. **The feature therefore remains disabled by default.** All four numeric limits must be explicitly configured together with activation:

| Environment variable | Required meaning | Synthetic test values (not recommendations) |
| --- | --- | --- |
| `ATTENDANCE_LOCATION_ENABLED` | Explicit activation | Keep `false` until approved configuration and device checks |
| `ATTENDANCE_LOCATION_RADIUS_M` | Pharmacy verification radius | 100 metres |
| `ATTENDANCE_LOCATION_MAX_ACCURACY_M` | Maximum device-reported uncertainty | 25 metres |
| `ATTENDANCE_LOCATION_MAX_AGE_SECONDS` | Oldest usable foreground fix | 60 seconds |
| `ATTENDANCE_LOCATION_CHALLENGE_MAX_AGE_SECONDS` | Signed action-check lifetime | 120 seconds |

These values are synthetic test inputs only, not recommendations, production defaults or owner-approved policy. The distance check requires the distance plus reported accuracy to fit inside the configured radius; poor accuracy cannot expand the permitted area. Existing kiosk or manager review remains available if location cannot be verified. Clock-in uses the established attendance time window; clock-out of an established session remains possible after the scheduled window.

Foreground GPS remains device-supplied evidence. The server rejects known simulated fixes, stale captures, malformed coordinates and challenge reuse, but a compromised client or concealed location spoofing can fabricate sensor facts. This implementation does not claim tamper-proof presence, continuous tracking or an authorization credential derived from GPS. No background watch, GPS history trail or raw-coordinate persistence is introduced.

## Executed evidence and remaining device obligations

All fixtures use synthetic people and pharmacies. Overlapping cohorts below must not be added into a unique-test total.

| Executed check | Actual result |
| --- | --- |
| Initial complete-migration SQLite GPS API cohort | 18 passed, zero skips, 1.418 seconds |
| Initial complete-migration PostgreSQL GPS API cohort | 18 passed, zero skips, 3.470 seconds; PostgreSQL 16.14 with `fsync=on` |
| Focused PostgreSQL integration on implementation checkpoint | **82 passed, zero skips, 101.661 seconds**: GPS API/races; existing online/kiosk lock races; PIN; break handling; clock-out notes/corrections; original private shift evidence; strict billing runtime ownership/acyclicity |
| Final additive timezone follow-up | **25 passed, zero skips, 9.578 seconds**: GPS API and lock races plus existing timezone-resolution tests; accepted NSW timezone remains authoritative even when current pharmacy state changes |
| Shared Core GPS and existing private-evidence transport | 2 passed, zero skips; exact authenticated request identity, no location/challenge in URL |
| Shared Core TypeScript | `tsc --noEmit` passed including the additive timezone fields |
| Migration drift | `makemigrations --check --dry-run` on PostgreSQL reported no changes |
| Strict backend import graph | Passed, unchanged 132 module-level and 69 delayed edges, zero unapproved mutual pairs; original cycle allowance unchanged |
| Independent Expo screen/capture execution | 14 passed, zero skips using actual screen/capture source with explicit native ports; this is a component harness, not installed-device evidence |

Two initial PostgreSQL attempts failed before test execution because a service in another execution namespace was unreachable. The corrected runner starts PostgreSQL and Django in the same command with a disposable lane-specific data directory and shuts down its owned server. Those infrastructure attempts are not labelled source-test passes.

The runtime source ledger needs regeneration on the final joined source because source references/line positions changed; its allowed-cycle baseline must remain unchanged. Root owns central CI registration and final candidate verification.

Actual Android/iPhone permission prompts, approximate-location behavior, location acquisition at a pharmacy, app/background/route focus transitions, network-loss recovery and screenshots remain installed-device obligations. The reviewer specifically identified route blur while a navigation stack screen remains mounted; root added a focus-epoch guard and reported 18 passing component checks including blur and timezone display. Component tests do not replace those device observations. Production activation, the six deferred commercial/leave decisions and complete Phase 3 acceptance remain separate.

## Additive installed-app fixture and observable outcomes

`testing.native_location_fixture` and `.maestro/native-location-attendance.yaml` prepare a separate native journey after the existing invoice/PDF verification, preserving the original mandatory flows. On iOS, the original share step stays immediately after the invoice journey; this new journey follows the PDF verifier. QR acceptance follows location acceptance and uses the same original synthetic worker account.

The fixture calls the existing native engine guard and network fence. It additionally requires `NATIVE_LOCATION_ACCEPTANCE is True` and the exact explicitly synthetic location policy. The guard rejects a production environment, a different settings module, non-local/non-test databases, uncaptured mail, disabled native flags and changed location thresholds. It seeds a separate synthetic pharmacy and a confirmed source-offer assignment relative to the current Brisbane time, including an overnight occurrence when necessary. Seeded completed history uses `MANAGER` provenance and contains an explicit synthetic-history note; it is not a GPS success or device event.

The installed app reads the actual scoped booking/history endpoint, displays those records and requests its normal foreground fix. The Maestro device-coordinate command is synthetic input to the operating system. It does not replace the Expo location module, turn off its simulated-location guard, inject attendance state or submit an API request outside the app. The mandatory final observation accepts exactly one of two outcomes:

- **Mocked location refusal: negative native evidence.** The app displays its simulated-location refusal and keeps the clock-in control available. The server must show only authenticated status reads and no challenge, clock request, new session, event or receipt. This outcome cannot be reported as successful GPS clocking.
- **Simulator canonical clock pair.** If the device does not flag the synthetic fix as mocked, the app must obtain the challenge, record actual canonical clock-in and clock-out events, explicitly confirm the recent opposite action if required, and reread the new history. Exactly one completed session and two `MOBILE_GPS` events/receipts must result. This is simulator execution, not physical pharmacy-location proof.

Both outcomes require actual installed-app screenshots; a timeout, inaccurate fix, stale fix, permission failure or out-of-area refusal cannot silently pass the flow. The verifier checks the materialized flow hash, response-only HTTP metadata, unchanged existing attendance, and exact finance/membership/booking fingerprints. It never logs raw coordinates, timestamps from the device, signed challenges, tokens or request bodies. Run the mandatory Maestro flow together with the verifier; calling the verifier or API contract tests alone is not installed-device evidence.

Executed fixture checks: **7 PostgreSQL contract tests passed, zero skips, 2.189 seconds**; **2 structural native-flow controls passed, 0.001 seconds**. The latter reject missing final outcomes/screenshots and optional/script bypasses. YAML parsed successfully into 19 top-level commands. These are preparation and server controls; no installed screenshot is claimed by this lane at this checkpoint.

Command support was verified separately from YAML parsing. The official [setPermissions reference](https://docs.maestro.dev/reference/commands-available/setpermissions) supports the nested permission map on Android and iOS. The pinned [CLI 2.13.0 declaration](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.13.0/maestro-orchestra/src/main/java/maestro/orchestra/yaml/YamlSetPermissions.kt) and [command conversion](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.13.0/maestro-orchestra/src/main/java/maestro/orchestra/yaml/YamlFluentCommand.kt) were read from GitHub; the declaration has the same blob `19590ec96e6c7af58eb6db483b2633e604176e74` at Android's CLI 2.11.0 pin. The official [setLocation reference](https://docs.maestro.dev/reference/commands-available/setlocation) describes its mocked OS location and Android API 31 minimum.

Root owns both generated `native_smoke_settings` sections and workflow wiring:

```python
from testing.native_location_fixture import SYNTHETIC_LOCATION_POLICY
NATIVE_LOCATION_ACCEPTANCE = True
ATTENDANCE_LOCATION_POLICY = dict(SYNTHETIC_LOCATION_POLICY)
MIDDLEWARE = [*MIDDLEWARE, 'testing.native_location_fixture.NativeLocationAcceptanceMiddleware']
```

Run `seed_native_location()`, the materialized `/tmp/native-location-attendance.yaml` on the existing installed app, then `verify_native_location()`. Retain `/tmp/native-location-baseline.json`, `/tmp/native-location-http.jsonl`, the materialized flow and Maestro's `native-location-*` screenshots. Register `testing.test_native_location_fixture` and `python -m unittest discover -s frontend_mobile/scripts -p test_native_location_config.py -v` in the appropriate existing contract/native gates. All these settings exist only in the generated disposable backend; production activation remains disabled.
