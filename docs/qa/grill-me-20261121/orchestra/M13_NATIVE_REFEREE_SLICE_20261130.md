# M13 native receiving-referee journeys — 2026-11-30

## Authority and boundary

Owner answer **GM-24-OD-17** requires referee pages in the app and an app
notification when the invited email belongs to a user account. This slice
implements the receiving-referee client using the canonical onboarding API and
M14 notification receipt validation. It does not create another reference,
invitation or notification service.

The isolated branch is `grill/package-c-m13-referee-mobile`, based on cumulative
C `8b0c256607b0b0754830a96d75883e7e1e9ed198`. It merges the original reviewed
shared transport commits `0addd66f93299e4269eeaf5a46c84cb073ae03c3` and
`7c130ddc` with ancestry preserved in
`1cf5a4a098af18efa8459abba3c3719cd940003a`. These transport commits distinguish
public signed email capabilities from authenticated UUID invitation locators.
The latter always relies on the server's current recipient authorization.

## Implemented client behavior

- `/referee/questionnaire/[token]` provides all nineteen existing response fields,
  explicit review and submission. `would_rehire` uses the exact canonical values
  `yes`, `no` and `with reservations`.
- `/onboarding/referee-reject/[token]` requires explicit confirmation. Mounting a
  decline link performs only a GET. An opposite concurrent terminal outcome
  remains a conflict requiring a current status read.
- The displayed candidate, role and referee context comes from the finite server
  response. URL display hints are ignored. Drafts and capabilities are not
  persisted by this feature.
- The native root authentication gate permits only the two bounded reference
  routes. A signed email capability can open without an app session, including
  after an unrelated app session expires. A UUID locator requires sign-in and
  preserves its exact finite return destination. Existing account/work
  restrictions still apply outside those receiving-reference routes.
- A `referee_request` notification resolves only when its UUID route and
  `invitation_id` payload match. Existing M14 current-account receipt rereading
  remains mandatory. Unknown referee kinds or arbitrary routes do not fall back
  to another destination.
- Account ID, email, session generation, token and mode key the form instance.
  Logout, account switching, lost focus and unmount invalidate asynchronous
  replies and captured callbacks. Wrong-account recovery uses canonical logout
  before inviting a new sign-in.
- Offline and slow states are explicit. A transport failure retains the draft
  and the exact pending write. Duplicate presses cannot submit in parallel.
  A subsequent `OPEN` GET cannot prove an unknown POST will never arrive, so it
  keeps the original write frozen and permits only the identical retry. A
  terminal GET or a definitive validation refusal resolves that uncertainty.
- Permission denial, expiry and unavailable requests remove loaded private
  context and draft data. Validation renders only known response-field errors.
  Success and already-answered states remove mutation controls.

The layout uses a scrollable form, keyboard avoidance, accessible field names,
headings and status announcements, and a bounded readable width. There are no
fixed-height questionnaire assumptions. Device rendering and larger-text
acceptance still require the separate platform gate below.

## Independent review and corrected defects

M13's independent source review identified an uncertain-write race: refreshing
an `OPEN` context previously cleared the pending response. The implementation
now retains its payload and action until a definitive outcome. Three additional
real handler/transport regressions cover lost acknowledgment followed by `OPEN`,
focus restoration before a late original reply, and an uncertain decline that
must not navigate into a competing questionnaire. M13 reviewed the correction
and closed this finding; its review did not claim to rerun the local cohorts.

The broader shared ownership gate found an inherited C registration omission.
`ea804999` had added `getAccountLifecycle` and `updateAccountLifecycle` to the
strict expected ownership test but had not added them to
`applicationExports.json`. Both real operations already existed in the
canonical auth API. This slice adds those two manifest entries. The original
exact export count, identity, owner and runtime assertions are unchanged.

## Verification evidence

Before the documentation-only addition, the frozen source under parent
`1cf5a4a098af18efa8459abba3c3719cd940003a` had SHA-256 source fingerprint
`ca3d9f296e0eba38f13e22c18cc47e3ea2ab04c6966efbf65b2e3d8c4a9710cb`.
Each runner checked source identity and fingerprint before and after execution.

| Cohort | Observed result | Evidence file |
| --- | --- | --- |
| Actual native components, transport, root auth, finite return routes, notification receipt/account switching | 108 passed, 0 skipped | `m13-referee-native-components-review-correction.log` |
| Shared build and five referee/browser/endpoint/lifecycle/ownership test files | Build passed; 85 passed, 0 skipped | `m13-referee-native-shared-review-correction.log` |
| Full Expo TypeScript | Passed | `m13-referee-native-ts-reviewed.log` |
| Architecture and shared boundary | Passed pre-commit; repeat strict boundary on committed source against the explicit base | `m13-referee-native-boundaries-first.log` |

The native cohort runs the real TSX handlers and shared onboarding transport in
the repository's component harness. It does not substitute a screen-shaped mock
or make live provider calls. The full Expo check uses the lockfile-matched actual
Expo Calendar 58.0.8 and Crypto 58.0.9 dependency modules; missing local module
links were repaired without changing application types or package versions.

Earlier failing harness, local dependency and missing ownership-manifest logs
are retained. The initial boundary run printed a missing optional Git ref before
using its supported fallback; the clean exact run specifies the immutable base
explicitly. None of these diagnostics is removed or represented as a pass.
Post-commit exact-head evidence is recorded separately by the integration lead.
The native and shared cohorts overlap in covered contracts and are not added
together as a single product acceptance total.

## Integration and remaining gates

The server invitation model, current verified-email recipient check, exact
duplicate/terminal response semantics and `referee_request` catalogue are owned
by M13 and are integrated separately. The client assumes a fulfilled submission
means the same response/action was recorded; `409` remains unresolved until
refresh or an identical retry. Backend implementation/acceptance must be
verified on the cumulative candidate before this feature is marked complete.

Root `_layout.tsx` also has independently developed cancellation maintenance
routes; integrate both additive route rules and rerun the real root gate cohort.
This slice does not change the canonical auth-session implementation.

No browser screenshot, native simulator, real Android or iPhone, actual delivery,
staging or production operation is claimed. Real-device checks must cover email
and app-notice entry, sign-in/account-switch return, offline and interrupted
submission, long forms and larger text, keyboard navigation, terminal outcomes,
and correct current-recipient denial. Full Senior Package Testing remains a
separate frozen cumulative acceptance gate.
