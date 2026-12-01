# Package C checkpoint 02 — 30 November 2026

Draft PR: https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/281

Package C remains isolated on `grill/orchestra-package-c-candidate`. No Package A/B branch was modified. No main merge, deployment, real payment, refund, production migration, or production-data change occurred.

## Integrated source and review

- Latest fetched cumulative A+B: `de785c8cf043197617a9a0458d481d1f75acb520`. The nine-commit advance adds versioned optional offer requirements and roster-hours comparison, and repairs the missing planned-break fixture behind the earlier inherited hosted failures. The source was independently reviewed for booking/profile/User lock order and calendar compatibility. This is not A+B acceptance.
- Explorer daily-view receipts and sitemap remain integrated from original `ed0a17e0` (published as `3767e35a`).
- Private personal-calendar backend: original `363f4cda`; immutable consent versions, device/account isolation, ordered snapshots, private busy intervals, canonical own-work projection, and availability conflicts. Native client work remains in its separate lane; server logout propagation is an explicit integration dependency.
- Explorer invitation consent: original `14925407161f6103cf4d3d7ac1530693c8eff2f9`. Explicit versioned consent invokes the existing onboarding upgrade; current inviter authority and historical administrator assignments are rechecked. Production legacy rows are unchanged. The unpublished consent migration was moved to `client_profile.0108`, depending on upstream `0107_offer_requirement_revisions`.
- Shared shift audiences: original `accb86d91482be37d215d40ec14338057a309cf6`. Tokens locate an opportunity; current public/member/dedicated-worker rules authorize the payload. Private links request sign-in without exposing shift information; removed membership, other accounts, Explorer Community access, hidden/internal rows and expired publication fail closed. Next, Vite and Expo handle denial/retry/account changes.
- Support/kiosk slice: `5ae3dbc4` plus retained migrations `75615fa13d0fa721e9dfa8f2560d127b0096eab4`. Permanent supplemental admin request history, exact Django bulk-action semantics, native-versus-web pairing binding, account-fenced Expo pairing, and shared privacy explanation. Domain-level administration reasons and before/after facts remain open work.

M8 first backend `5512730d` passed its lane cohort but is not part of this published checkpoint. Review follow-ups are being implemented before integration: stale retry authorization, database-level history protection, ended-shift reporting, own-team no-fee release, and separating no-show replacement cover from 48-hour adjudication. Financial operations continue to use M1/M6 and synthetic provider objects.

## Reproducible local evidence

All logs below are retained under `evidence/package-c-20261130/`. `checkpoint2-log-manifest.json` records their hashes. Counts describe individual cohorts and must not be added as unique-test totals.

| Exact source / environment | Cohort | Result |
| --- | --- | --- |
| Published `d3a8dcf3ffae4bafae7cf9bee92d361f8c40d906`, local PostgreSQL 16 with fsync and synchronous commit | Initial daily views, sitemap, Explorer API | 33 passed, 0 skipped |
| Original `14925407161f6103cf4d3d7ac1530693c8eff2f9`, local PostgreSQL 16 | Explorer consent and retained membership contracts | 67 passed, 0 skipped |
| Integrated `28411c880b46e60c2ea6f525fe246004c1e84890`, local PostgreSQL 16 | Daily views, sitemap, Explorer API/consent, personal calendar, upstream offer requirements, roster hours/publication | 123 passed, 0 skipped |
| `75615fa13d0fa721e9dfa8f2560d127b0096eab4`, local PostgreSQL 16 | M17 audit, pairing, B62/B65, roster administration, government-ID deletion/recovery | 59 passed, 0 skipped |
| Integrated `eb2604b53458bd13d0086ebb7991dc6b6ef44b27`, local PostgreSQL 16 | Support, pairing and serializer/foundation/domain ownership | 33 passed, 0 skipped |
| Integrated `81ff3345e48bb11ff2833435ddcae06c9ff1d343`, local PostgreSQL 16 | Current shared-shift audiences | 8 passed, 0 skipped |
| Integrated `81ff3345e48bb11ff2833435ddcae06c9ff1d343`, Node actual-component/route harness | Shared-shift screens and finite native authentication return routes | 18 passed, 0 skipped |

Additional M17 component cohorts: 6 actual Expo pairing-screen tests, 24 actual Vite kiosk-page tests, and 16 pairing-dialog tests passed; standalone pairing 10 and native proof/recovery 3 passed. These do not constitute browser screenshots or real-device acceptance. Retained failed runs and negative controls document the faults corrected during review.

The shared CI workflow now explicitly includes the available C consent/share, kiosk, private-calendar and support cohorts. Existing gates remain intact. Native calendar and further M8/M13 tests will be added when those sources are integrated.

## Hosted evidence and remaining gates

At fetched A+B `de785c8c`, hosted Backend Finalization Contracts and Serializer Decomposition Contracts recovered to success; security, static/mobile lint, runtime audit and smoke checks also reported success. Shared Core Consolidation and M1 PostgreSQL triage were still running at the observation. The earlier C `d3a8dcf3` inherited the planned-break fixture failure; failed evidence is preserved. No later local pass is labelled as a hosted pass, and no Full Senior Package Testing run is claimed.

Local browser visual review remains blocked by a missing Chromium executable and denied official browser download. The connected browser lacked its originating context, and the cloud browser could not access the local server. No screenshot baseline was accepted. Native simulator/hardware, authorized provider environments, full native app configuration, staging rehearsal and owner-only release actions remain explicit gates.

Ongoing lanes: M8 canonical cancellations/referrals/reliability/financial remedies; M13 30-day account lifecycle and retention; M16 native calendar completion and logout integration; M17 complete domain administration history, support queue and release rehearsal. Full cumulative acceptance remains conditional on final A+B acceptance and complete integrated C source.
