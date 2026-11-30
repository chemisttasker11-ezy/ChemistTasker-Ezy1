# M8 Expo cancellation and replacement workflows — 30 November 2026

## Implemented journeys and owner authority

The native cancellation board and case routes use the existing shared cancellation controller and canonical M8 endpoints. Original PR184 R04D/D04 requires manager approval before a worker request releases confirmed work. NOPEN prohibits worker monetary penalties; GM15-05/06/07 defines normal/urgent requests and preserves an unanswered request as evidence. GM15-09 limits private proof to disputed consequences. These decisions are retained in the Package C owner register and the M8 backend closeout.

Confirmed worker bookings, owner assignments and membership-removal blockers link to the same cancellation board. Cases support the server-authorized actions for mutual agreement, worker requests, manager approval or decline, withdrawal, no-show responses, disputes, appeals, refunds/reposting, invoices and replacement decisions. The client displays the server's financial and permission decisions. It never computes a fee or releases a booking locally.

An awaiting worker request clearly keeps the booking confirmed. Approval after a selected start requires the explicit unperformed-work attestation supplied by the server. Ordinary responses ask for a shareable message; private evidence is offered only for disputes and appeals. Replacement acceptance explicitly says that it waives the cancellation consequences.

## Authority, navigation and recovery

- Case and board state is scoped to the current account and current role/memberships/admin assignments. The shared controller rejects results after the account or authority changes and serializes mutations with reusable request keys.
- A successful authoritative case update remounts the action form using case ID, state and latest action identity. Failed requests keep the user's inputs and retry identity.
- Invoice links use the server's issued/received workspace. A client cannot manufacture a destination for a case without an authorized workspace.
- Replacement booking navigation executes the real shared target-aware handoff, checks positive integer target IDs and selects the exact currently authorized pharmacy. Tests prove a case for pharmacy B does not use the previously selected pharmacy A; unrelated managers are refused.
- Reposting notifies matching workers only for the public audience when the user selected notification. Changing the audience removes that flag.
- Signed replacement and finite case URLs survive sign-in without permitting arbitrary return routes. The auth-return regression retains the real shared exports and actual OTP/reset screen behavior.

## Independent Light Review and local evidence

The separate web/release reviewer inspected the three-file implementation diff, actual shared handoff use, server permissions, account fence, success acknowledgement, error recovery and conditional attestation. No blocking defect remained. The wording was then made neutral for both manager and worker views.

Before that wording-only adjustment, the local actual-component/auth-route cohort passed **92 tests, zero skipped** in 5.146 seconds. Own-worktree shared-core build and Expo TypeScript passed. Logs are retained at `evidence/m08-expo-approval-reviewed.log` and `evidence/m08-expo-approval-ts-built.log` in the execution workspace. An earlier stale shared build and an earlier duplicate test-loader mapping failure remain recorded; neither is counted as a pass. The integrated checkpoint records the subsequent exact-commit verification command and result.

This is component and source integration evidence. It does not claim a native simulator, physical Android/iPhone, accessibility visual inspection or final cumulative acceptance. M8's remaining backend policy and future-occurrence replacement dependencies remain recorded in the consolidated register.
