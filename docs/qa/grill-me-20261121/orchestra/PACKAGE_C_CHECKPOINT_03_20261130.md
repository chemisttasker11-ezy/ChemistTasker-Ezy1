# Package C checkpoint 03 — reviewed calendar, sharing and admin integration

## Source and authorization

Draft PR **281**: https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/281

Published implementation: `1b51bba3ceff6f6adf9514117967cbd7e2c5b22f`; exact local source `1af72f7cd6a9157fac1b627984642f6b7a18da81`; identical tree `7861b0336338913bc2c0751c86c17d90ed093820`. A fresh remote fetch, empty source diff and explicit ancestry checks verified the non-force advance from `d3a8dcf3`. Upstream A+B `4196e8a8604e7a63b9771740faf03af5c4b2bcea` is an unchanged parent. No A/B branch was modified.

The owner's current instruction authorizes isolated C development in a new PR. Historical HOLD statements in the retained A+B handovers do not cancel that authorization. A+B acceptance remains pending; neither this publication nor successful synthetic tests authorize main merge, production operations or final release approval.

`PACKAGE_C_PUBLICATION_02_20261130.json` records all 21 original-to-published C source mappings and ordered parents. `evidence/package-c-20261130/package-c-checkpoint2-original.bundle` preserves original local objects, with the four recorded published upstream prerequisites. This document follows the mapped implementation source; it does not pretend to have tested its own future enclosing documentation SHA.

## Implemented and independently reviewed

The earlier Explorer daily-view, sitemap, invitation-consent, current-audience sharing, kiosk pairing, privacy and supplemental administration-history slices remain integrated. Checkpoint 02 retains their source-specific evidence.

Native M16 `2ff8dc3f` is integrated. Android/iOS calendar access uses the verified Expo native API and explicit import/export consent, a device-specific secure identifier, stable event provenance and account-isolated recovery. Only personal work is exported. Imported availability contains busy intervals, not event titles, notes, attendees or locations. Manual availability and confirmed work are preserved. Synchronization runs on foreground/resume/reconnection/manual use and periodically while open; background delivery is not claimed. Runtime 1.1.2 and the added native module require a new installed build.

Root review found that the new calendar page was absent from the actual application role gate. The gate now admits calendar maintenance and consent withdrawal, including for an account whose professional-registration gate prevents new work. The existing manager and new-work guards remain tested. The M16 migration rehearsal starts from its actual predecessor, `talent.0015_daily_post_views`, preserving existing manual availability through forward/reverse/forward application.

Independent architecture review reproduced an inherited administration vulnerability: sharing Django's admin registry did not change the registered ModelAdmin instances' `admin_site`, so actual model URLs used the original wrapper and bypassed OTP and the new transaction audit. The OTP site now binds each registered ModelAdmin before URL construction, including subsequently constructed inlines. Real HTTP tests cover unverified GET and POST, valid OTP and CSRF, recorded actor/target, and atomic rollback when audit persistence fails. Both failing negative controls and passing corrections are retained. This closes that defect; domain-level reason and before/after history remains a separate active M17 slice.

The latest B continuation's retained post withdrawal/reopening, private confirmed-booking notes and leave classification were reviewed and integrated. Current-audience sharing and sitemap now preserve both packages' exclusions. Withdrawn posts cannot be shared even by a current manager. No already-published B migration was edited: its `0108`, `0109`, and `0110` are unchanged; unreleased C invitation consent was moved to `client_profile.0111` after `0110`. M13 personal-file erasure is reserved as `0112` after that consent migration.

## Reproducible evidence

Logs are under `evidence/package-c-20261130/`; `checkpoint3-log-manifest.json` retains hashes and sizes. All PostgreSQL cohorts use disposable PostgreSQL 16 with fsync and synchronous commit enabled. Provider objects and addresses are synthetic. Counts overlap and must not be added as a unique project total.

| Source | Environment and actual cohort | Result |
| --- | --- | --- |
| `15e30ac6ecb08ccebf5892a6c4da85f03389cce1` | Real admin URLs, registry and permanent request ledger; PostgreSQL | 20 passed, zero skips, clean unchanged source |
| `03a454a9a4c278bd7e90c12b5a2f2e6dc8577800` | Current shared/sitemap audiences, Explorer consent, native-calendar server/migration, support/admin, B post/notes/leave functionality and PostgreSQL concurrency | 139 passed, zero skips, clean unchanged source |
| Same `03a454a9` | Actual calendar/auth/availability, B booking-note/post/leave client controls | 224 passed, zero skips, unchanged source |
| Same `03a454a9` | Shared build and four domain/wire/export contract files | 33 passed, unchanged source |
| `1af72f7cd6a9157fac1b627984642f6b7a18da81` | Actual root role-gate calendar route and retained authorization regressions | 10 passed, zero skips |
| Same `1af72f7c` | Complete Expo typecheck; complete Vite application typecheck and build | Passed, clean unchanged source |
| Native lane `2ff8dc3f854976deedb27a2081148eed2d7a1d2b` | Calendar PostgreSQL/migration, native component/auth/availability, shared contract/build, application typechecks/build | 39 PostgreSQL; 113 component; 28 shared contracts passed in distinct overlapping cohorts |

The first exact admin rerun accidentally used the host Python without psycopg; its failure remains retained and is not a pass. The corrected interpreter run is `m17-real-admin-route-exact2-pg.log`. Initial valid-form and fixture diagnostics remain in separate files; no failed-run evidence was removed. The root-route log's source is the explicit `1af72f7c` commit made immediately before that command; source was unchanged during execution.

Hosted checks at the published head are pending. Their conclusions must be recorded separately. No earlier head's hosted result is substituted. The local browser was unavailable, and browser policy rejected the local page connection; no alternative bypass was attempted. No screenshots were accepted, and no simulator or physical Android/iPhone result is claimed. Native config-plugin compilation was isolated; whole-app native introspection lacks the real Google service configuration.

## Remaining implementation and integration

- M8 canonical backend and shared controller have a clean-source 220-test PostgreSQL lane result at `f140f869`, but are not included in this checkpoint. Independent review is correcting pharmacy-invoice authority and its revocation/delivery race before integration. Native cancellation/referral controls have 58 component/route tests and are under independent review; actual visual/device acceptance remains open.
- M13 lifecycle core `9fc4f311` implements pause first, explicit deletion reason, canonical obligations, persistent request identity, recoverable intent closure, 30-day wait and personal-file erasure queues. It is being connected to M8, the canonical financial record owner, calendar logout and current-participation gates. Provider/inviter write serialization is active follow-up work.
- M16 logout carries the device identifier locally, but server transport and verified-refresh-token revocation are an explicit pending integration dependency. No claim of completed server logout propagation is made.
- M17 domain-level reason codes, before/after snapshots, affected-account exports and sensitive-admin restrictions are being independently tested. Canonical cancellation support administration is prepared in its own lane. Operational rehearsal, provider verification and the full release inventory remain open.

Full Senior Package Testing is reserved for the final integrated candidate after A+B acceptance and C implementation. Mandatory owner/provider/device obligations remain named, not waived.

## Consolidated unresolved dispositions

The decision register distinguishes confirmed policy from proposals: the lower notice boundary and exact at/after-start 20% fee are implemented from the explicit sources; public booking origin remains frozen at confirmation. Partial multi-day platform-refund allocation has no approved proration rule. A precise automatic no-show release threshold has not been found in the authoritative answers; explicit attested release is separate from 48-hour adjudication, and already-started replacement work must preserve the canonical future-offer boundary. The seven-year financial retention duration is confirmed, while the exact start-clock and unnecessary historical-personal-data disposition require explicit reconciliation. None is silently approved by this checkpoint.
