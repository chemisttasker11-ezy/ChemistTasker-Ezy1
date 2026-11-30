# M13 referee implementation — 30 November 2026

Authority: final plan section R / GM-24 and owner decision OD17 require native referee forms and an app notice when the referee email belongs to an account. Decision 59 requires current account isolation and personal erasure. This work remains isolated Package C development; no production data or provider actions were performed.

## Shared transport contract

The current questionnaire submission and rejection routes remain canonical. A GET context on the submission route supplies only state, candidate name, role and referee name. The native and browser clients use the same finite context and the same 19 existing answer fields. `would_rehire` is `yes`, `no` or `with reservations`.

An emailed signed capability is public and carries no application bearer token or browser cookies. An opaque UUID in an app notice requires the authenticated current recipient; browser mutation uses the existing CSRF bootstrap. Route tokens are bounded and encoded, and neither transport falls back to an unsigned identifier. Referee response text is never stored by these helpers.

The new `getRefereeRequest` / `browserGetRefereeRequest` exports and their owners are registered without relaxing the strict export inventory. Existing browser regression assertions now specifically require `omit` credentials for public referee links, retain no-bearer assertions, and check the encoded legacy token path.

Validation: shared-core build passed; 43 transport/browser/endpoint tests passed in the isolated `m13-referees` worktree. Logs: `m13-referee-shared-build.log`, `m13-referee-shared-first.log` in the session evidence directory. These are local synthetic HTTP transport tests, not hosted exact-head CI or server/native acceptance.

## Integration status

This transport commit is the dependency for the independently assigned native UI lane. The server invitation/current-recipient service, migrations, native and web questionnaire integration, and current-recipient notification binding are separate in-progress slices. The transport result alone does not close OD17 or M13. Physical Android/iPhone and screenshot evidence remain separate requirements.

Reserved migrations: new owning-domain `onboarding.0001` for invitation identity, and `client_profile.0113` after `0112_profile_file_erasure` for retained response linkage. The parent integration lead confirmed these reservations on 30 November; no migration in this slice is released.

### Independent transport review correction

Root review of `0addd66f` found the application transport's default cookie policy
remained `include` despite `skipAuth`. Signed emailed GET, submit and reject now
explicitly set `credentials: omit`; UUID account actions retain the configured
authenticated transport. Tests inspect the actual fetch credentials and bearer
headers for all three operations, including Expo web's ambient-cookie case.
