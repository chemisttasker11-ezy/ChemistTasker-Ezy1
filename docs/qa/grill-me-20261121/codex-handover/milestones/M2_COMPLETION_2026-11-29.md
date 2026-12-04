# M2 — independent identity completion (29 November 2026)

Status: change list for owner review; implementation in progress. Stacked on PR #271, not merged. Light Senior Review until final acceptance.

## Change list
- Restore canonical shared-core ownership for the three M2 Expo auth calls: two-factor completion, email-code resend and registration email correction. Preserve Axios interceptor, error shape, native secure storage, account binding, and existing browser cookie/CSRF flows. No new auth endpoint or library.
- Verify all sign-in/account requirements in the final plan and M2 status: challenge/recovery (email, authenticator, backup), trusted devices, CAPTCHA and lockout, session duration, device sessions and revocation, AHPRA hub access, mobile unlock wording, last work area, phone changes, terms acceptance and email correction. Keep new enrolment disabled until the documented rollout conditions are met.
- Vite, Next-owned routes and Expo: retain existing accessible challenge flow; make changes together when required, verify keyboard/reader, offline/error, touch targets and phone layouts. Do not widen scope to unrelated UI.
- Backend: use users domain services, preserve sign-in/token/CSRF semantics, no new migration or URL for transport remediation. Record any further API, migrations, events, and Celery changes separately.
- Acceptance: strict full-tree and changed-line shared-core audits, exact transport and error tests, PostgreSQL and baseline comparison, auth lifecycle tests, shared-core tests, three clients' type/lint/build/test, architecture/API audits and full Senior Package. Native device, browser visual, actual sign-in provider and owner-local gates remain required.
- My call: use the existing native Axios compatibility seam with typed injected POST operations owned by shared-core, rather than replacing the transport or allowlisting the bypass. Fail closed on two-factor/cache failure; enrolment remains off.

No main push, merge or deployment. Owner result approval remains required.

## Independent implementation checkpoint
- `a1c8a765` and `67b657b3`: canonical shared-core native identity operations for two-factor completion, resend and email correction. Preserve the existing native Axios transport object and browser cookie transport. No API routes changed. The initial callback implementation exposed one unresolved transport call; corrected by injecting the established typed transport object into shared-core domain operations rather than changing the audit/manifest.
- CI run [46225620312](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46225620312), code head `67b657b3`: shared-core strict transport inventory passed its step (test execution reached); test job failed on the real mobile transport VM fixture missing the new shared route export, and the sibling Next package not being resolvable in the isolated shared-core CI installation. This commit supplies the real canonical constants to the existing VM and adds three signed-out native auth negative/positive controls; test-only alias resolves the real shared-core source for cross-package tests. No tests removed or weakened; rerun required.
- The independent branch still inherits the M1 Talent/Shifts import-cycle failure from PR #271; PR #272 corrects it. Do not classify the inherited failure as a new M2 defect or change architecture allowances. The final combined stack must be green.
- All other M2 rollout requirements remain open until independently verified. No enrolment enablement, merge or deploy. Owner-local device evidence is still required.
