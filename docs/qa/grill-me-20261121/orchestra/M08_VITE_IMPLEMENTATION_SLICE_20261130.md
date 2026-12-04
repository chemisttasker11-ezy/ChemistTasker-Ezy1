# M8 Vite cancellation and referral implementation

This is an isolated Package C implementation slice for independent Light Senior
Review. It does not certify the cumulative A+B candidate, complete M8, hosted CI,
browser/native acceptance, or release readiness. It preserves the canonical M8
controller ancestry through `f140f8696caaa590015fdd1f5a3d12014908cec8` and the
original shared invoice-workspace contract commit
`13d8ae1425b8650035ec0b02ea44fcd073194887` by fast-forward.

## Requirements and owner authority

The original `codex-handover/research/answers-all-379.txt` remains authoritative:

- **FEES / GM15-04:** the backend calculates the approved lower-boundary pharmacy
  cancellation pay. The client displays the returned occurrence snapshot and
  signed preview without a fee calculator.
- **Original PR184 NOPEN:** workers incur no monetary cancellation or no-show
  penalty. The later FEES percentage correction concerns pharmacy cancellation
  pay and does not withdraw NOPEN. The recovered original decision register is
  retained by the integration lead; the UI explicitly states this policy and
  the regression fixture uses `fee_recipient: 'none'` for a worker cancellation.
- **GM15-08/09/10/13/24/25:** explicit mutual agreement, private support proof,
  48-hour no-show response, 14-day appeal and five-day support response. Clients
  display the server's deadlines and current action permissions.
- **GM15-15/16/17/19, GM17-Q02:** explicit no-show cover attestation, colleague
  referral and consent, manager review, approved refund/repost choice, allowed
  repost audience and optional matching-worker notice. No suggestion is a
  booking, and no returned request is represented as a settled provider refund.
- **GM-16-Q14 / GM17-Q05:** cancellation pay enters the existing M6 invoice
  workspace; parties use the issued or received mode returned by the server.
- **GM15-26/28/29/30/42 and corrected GM-04-Q11:** reviewed public-origin
  reliability remains separate from stars and repeat-work feedback; warnings
  use the confirmed three-incidents/six-month policy.
- **M4 membership removal and GM26-Q40:** the current pharmacy/member handoff
  reaches the same M8 board. M13's account lifecycle links use this canonical
  destination. Ordinary internal roster work stays in the existing roster.

## Implemented client behavior

The Vite routes are protected children of `SharedDashboardWrapper`:

| Route | Behavior |
| --- | --- |
| `/dashboard/booking-cancellations` | Current authorized booking occurrences, explicit pharmacy/member filters, public-booking reliability and case history |
| `/dashboard/booking-cancellations/:caseId` | One currently authorized case; no new-booking form on a case-only view |
| `/dashboard/booking-cancellation-referral?token=…` | Signed locator, current audience API, ordinary own-worker application, explicit replacement consent and app handoff |
| `/dashboard/booking-cancellation-invoice?invoice=…&workspace=issued\|received` | Existing `FinanceTheme` and `FinanceWorkspace`; strict finite mode and positive invoice ID, with the canonical invoice API retaining authority |

`createCancellationController` owns the board's network operations, in-flight
mutex, preview invalidation, idempotent retry UUIDs and mutation recovery. The
UI groups accepted occurrences by posting and worker, displays their accepted
time zone/overnight instants, and requires a reason and a reviewed server preview
before the explicit confirmation. Cross-worker selection is refused by that
same controller.

Case actions expose only current server flags. Agreement, decline, dispute,
appeal, response, invoice preparation, refund, repost, release-for-cover and
replacement decisions have a separate confirmation step. Private evidence has
a distinct support-only field; normal case history displays the shareable
summary. Repost sends matching-worker consent only for the public audience.

The worker replacement route ignores arbitrary supplied navigation URLs and
constructs a finite own-role application path. Manager review validates the
server destination against the exact case shift/pharmacy. Invitation copy uses
the canonical public-site origin, provides a visible copy fallback on clipboard
failure, and writes no token to persistent browser storage. App handoff preserves
the token through the existing `/mobile-checkout-return` entry.

User/session/authority/filter keys remount protected controllers. Unmounted or
previous-session responses cannot restore records. Permission and session
failures clear previously loaded case data. Invoice mode/ID changes also remount
the existing workspace. Replacement consent retains its request UUID across an
uncertain response and checks the returned shift before updating the screen.

Existing confirmed-shift pages, worker/owner/organization/admin navigation,
M4 membership removal and M7 received ratings expose real entry links. Finite M14
receipt routing uses the existing authenticated receipt reread before navigation.
The AHPRA freeze exception covers existing cancellation cases and invoices; a
replacement referral remains new participation and stays blocked by that gate.

Next remains the public site. Its development redirects include all three
cancellation prefixes. The existing production single-origin dashboard rewrite
continues to deliver the authenticated Vite surface.

## Ten UI states

| State | Implemented behavior and executed component control |
| --- | --- |
| Empty | No eligible posted work/cases and no additional history are stated explicitly |
| Loading | Current board/referral spinner and status; competing submissions disabled |
| Error | Safe error, retained uncertain mutation input and same-request retry |
| Offline | Explicit offline notice; mutations/refresh disabled until connection returns |
| Slow connection | Delayed status after five seconds without discarding an in-flight request |
| Zero results | Search distinguishes no matching results from an empty account |
| Permission denied | Protected contents removed on 403/404; current-access guidance |
| Session expiry | Protected contents removed on 401; sign-in guidance and canonical return link |
| Validation | Invalid/duplicate filters, unreviewed preview, missing reason/consent/attestation and invalid invoice mode cannot submit |
| Success acknowledgment | Recorded proposal/report/action/consent clearly distinguished from confirmed work and settled refund |

MUI labels, fieldsets, heading hierarchy, status roles, responsive stacks and
wrapping support accessible use. Real browser accessibility, larger-text and
visual inspection remain outstanding; component tests are not screenshots.

## Local validation and retained diagnostics

All checks use this isolated checkout and its own shared-core build. The runtime
runner records the source HEAD, tracked/untracked source fingerprint, command
and unchanged-source result. No live backend, charges, refunds or provider
objects are used by these client tests.

Reproduce the actual source-driven component and route controls:

```text
node --test frontend_web/src/features/cancellations/cancellations.test.mjs \
  frontend_web/src/features/cancellations/routes.test.mjs \
  frontend_web/src/pages/marketplaceAlerts.test.mjs \
  frontend_web/src/layouts/m4TopBarAccountRace.test.mjs \
  frontend_web/scripts/auth-flow.test.mjs
```

The new files execute shipped TSX handlers and the real shared controller.
Renderer/browser/network/session/clock adapters are isolated, with actual
React Router route matching, actual canonical sign-in-return logic, and the
installed Next route-testing/destination compiler. They do not substitute a
second cancellation implementation.

Pre-commit evidence under `/workspace/scratch/edcae5380c29/evidence/`:

- `m08-web-components-seventh.log`: **94/98 passed**, zero skipped; all **28**
  new cancellation/route/ratings controls passed. The four remaining failures
  are the pre-existing `m4Explorer.test.mjs` React stub missing `useRef` on this
  older isolated base. Original published A+B commit
  `698f0f4c8aeda3bbe0d4200a2bb7aca8376dc5e7` already fixes that harness; cumulative
  C has its ancestry. It is not reimplemented here. The complete cohort must
  run again after integration, without removing those assertions.
- `m08-web-shared-second.log`: **38** shared cancellation/domain-contract tests
  passed and the real shared-core TypeScript build passed.
- `m08-web-app-second.log`: full Vite application TypeScript check with
  `-p tsconfig.app.json` and production build passed. Existing bundle-size
  warnings are preserved; their threshold was not changed.
- `m08-web-boundaries-first.log`: architecture audit passed and browser-fixture
  syntax parsed. The strict shared-core changed-line audit compares committed
  revisions, so the definitive audit of this slice runs after commit.
- Failed first-through-sixth diagnostics remain. Initial harness repairs added
  the TS filename for generic syntax, DOM whitespace normalization and actual
  shared capability constants; no product permission or fee assertion was
  weakened. The official Next experimental response helper drops URL ports
  while constructing its response. Real redirect matching is tested with an
  explicit HTTPS origin, and Next's actual destination compiler independently
  verifies default port 5173 and signed-query preservation.

The broad runs overlap and must not be added into an invented total. A clean
committed-head repeat of the applicable component cohort, shared tests, full
Vite app check/build and strict committed-diff audits is recorded separately by
the integration lead before accepting this slice.

Five complete browser journeys are prepared in
`frontend_web/e2e/frontend-cancellations.spec.mjs`: interrupted confirmation,
no-show attestation/private dispute proof, replacement consent/app return, and
current-access withdrawal/invalid scope, plus a worker's manager-reviewed request
and reasoned withdrawal. They are **not executed** here. The
available Chromium wrapper points to a missing executable; the attempted
official browser download returned 403. Browser/visual evidence cannot be
claimed from the source-driven component cohort.

## Integration gates

1. Integrate the M8 backend's NOPEN correction and current
   `invoice_workspace` projection. The shared type-only commit does not certify
   the uncommitted backend behavior.
2. Preserve the root composition binding of M13's current-audience
   `shared_shift_visible_to_user` for referral access. No temporary permission
   fallback is introduced in Vite.
3. Reconcile the existing upstream notification/navigation changes and run the
   broad Explorer cohort with the original B harness correction present.
4. Independent root Light Senior Review, exact committed-source evidence and
   hosted CI remain required. Browser/visual, Android/iPhone, provider staging,
   rollback and full frozen-candidate package testing are separate gates.
5. Server/owner policy gaps already in M8's consolidated register, including
   same-day replacement timing and unresolved financial allocations, remain
   server-blocked or in support review. The UI invents no policy or engine.

No A/B ref was modified, no main merge or deployment was performed, and no live
financial or production data operation was executed.

## Follow-up: original R04D manager approval

Original owner **R04D**, carried forward by the final plan, requires the manager
to approve a worker's public-booking cancellation; **GM15-05/07** distinguish the
notice/emergency pathway. The original M8 shared contract
`7d4c409a9b4b399d8f3b7ca9797cfdf3c8fea5f1` is merged with its existing backend
ancestor `35204fb6be6e06ab2a31be0c6406e546f9c670ea`, preserving both histories.
This client does not certify that backend's separate review or PostgreSQL gates.

The worker preview now explicitly says when manager approval is required and
uses **Send reviewed cancellation request**. An `awaiting_approval` response
states the booking remains confirmed; time passing never implies release.
Requested/approved timestamps and the server's urgent classification are shown
without deriving an approval deadline on the client.

Current server flags control manager approval/decline and the requesting
worker's withdrawal. Each requires a shared explanation and explicit
confirmation. Approval after the booked start additionally requires the
server-requested attestation that the selected work was not performed. It does
not infer a no-show. Private dispute evidence is not collected for an ordinary
approval/withdrawal. A worker who is also a manager receives no self-approval
action when the server denies that authority.

Actual TSX controls cover the retained booking, explicit request/acknowledgment,
required manager reason and attestation, decline/withdrawal, and omitted
self-approval actions. Exact-source follow-up evidence is recorded separately;
the initial `a2e91fec18d562ef4fd7e3e62a65d758d9e33cf7` slice's clean checks
passed 93 applicable client controls, 38 shared tests, the full Vite app
TypeScript/build, and strict committed-diff architecture boundaries. Those
figures describe that source only and are not added to later cohorts.

The follow-up's frozen pre-commit source, parent
`3f8016efa6d03f8a181329f6189bbfc7871abfcd`, passed **96 applicable client
controls**, **39 shared tests plus the shared build**, and the full Vite
application TypeScript check and production build. Each run verified unchanged
source fingerprint
`c2c5d70dafec6d48e5d49113ada049dbf451c61a8337251b31b994c2a285b10d`.
Logs are `m08-web-manager-approval-components-first.log`,
`m08-web-manager-approval-shared-first.log` and
`m08-web-manager-approval-app-first.log` in the local evidence directory.
The following commit freezes this source for independent review and a clean
exact-head repeat. Browser fixtures remain unexecuted, and manager approval's
backend implementation and PostgreSQL acceptance remain the M8 lane's separate
integration dependency.

## Independent review correction

The M8 implementation reviewer found that an ordinary no-show response accepts
a shared message, while private evidence belongs to the dispute/appeal actions.
The response form now states that distinction and sends no unsupported evidence
field. A new real-component control verifies its exact request body; the
existing dispute/appeal proof assertions remain intact.

An authoritative case update now closes and clears the selected action. The
actual shared controller regression exercises an interrupted manager decision,
retained typed explanation, identical retry UUID/body, successful acknowledgement
and refusal of a captured stale confirmation handler. A transport failure leaves
the case object unchanged and preserves the form. Replacement wording now says
**waive consequences**, consistent with NOPEN, and still requires confirmation.

The correction's frozen source passed 99 applicable component controls and the
full Vite app TypeScript/build. Evidence is
`m08-web-independent-review-components-second.log` and
`m08-web-independent-review-app-first.log`; source fingerprint
`bc4aae1cfee47ee4a621b3353ca2ba01b69e47158e2f17aa20ff43b25216dccb`.
The first component log retains a test-fixture controller-construction error;
the fixture was changed to call the existing canonical options-object signature.
No product assertion or regression was removed.

The same reviewer identified an M8 server projection that omitted the current
audience from repost choices. That backend correction remains owned and tested
by M8. The client continues to require an explicitly returned allowed audience.
