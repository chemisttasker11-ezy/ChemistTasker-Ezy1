# EX-02 worker detail — scoped regression checkpoint (not final acceptance)

Parent: 9343d5f1abe776a6718d43e6967b7f0f60bc463f. Existing EX-02 atomic batch correction retained. Backend `backend/shifts/interest.py` uses transaction.atomic, locks shift/participants, validates submitted slot membership and writes through the existing interest service. No backend policy change.

## Confirmed defects
- Unguarded worker detail/interest/rejection reads could overwrite a newer account or refresh. Old responses could report success after changing session. Repeated taps could initiate multiple application operations.
- The detail page did not disable global, unscoped applied/rejected marker hydration in `useShiftPersistence`.
- The shared ShiftList selected-slot click handler unconditionally cleared all selection after ShiftsBoard handled a rejected request. The board already removes submitted selections only after successful execution.

## Changes
- Key the detail and descendant board to route, account, role, persona, assignment, backend origin and session generation; invalidate effects on unmount; latest-load ticket; synchronous response lock; reject stale callbacks; use backend-derived application markers rather than global browser storage.
- Keep the canonical single request for multiple dates; reject empty/malformed selected IDs before transport; preserve existing whole shift and individual slot contracts; prevent the existing legacy rejection fallback from issuing new requests after a scope change.
- Remove the redundant unconditional selection clear from ShiftList; leave the successful-selection removal in ShiftsBoard unchanged. This shared-component adjustment is source-reviewed only; rendered and actual React/browser verification remain required.
- Add the actual transpiled-page behavioural harness to hosted and isolated QA commands.

## Evidence
Exact original page blob 8ac0a3f7ebd0eeb1db7827b3f9d10d0f05f184e9 reconstructed and verified. Candidate blob 717b5889da9380479bed61ebabd7ce474ca6c5a0 and regression blob 7fb6e083258f8c3b6a5e1cd253ebee3d53d35fcc locally tested and matched uploaded Git blobs.
Node 22.16.0 / TypeScript 5.8.3. Command from frontend_web: node --test src/pages/dashboard/sidebar/WorkerShiftDetailPage.test.mjs. Six passes, zero failures/skips/cancellations. Mocked hook/component lifecycle and shared-core services, NOT real React, Django, DB, or E2E acceptance.
Negative control: exact original source with same harness, filtered to account/route changes, newer refresh, old mutation completion and whole-shift/selected-slot contract. Three expected failures (old markers replace current markers, stale refresh wins, stale mutation incorrectly resolves), one pass (existing whole shift/slot contract).
Hosted exact-head results and full integration not yet verified.

## Remaining
Full date eligibility, authoritative persisted state, concurrent real DB requests, network recovery in browser, selection rendering, cross-persona/native parity and independent code review remain mandatory. No claims that all EX-02 conditions are satisfied.
