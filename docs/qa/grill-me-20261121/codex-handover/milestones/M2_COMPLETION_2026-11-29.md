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
