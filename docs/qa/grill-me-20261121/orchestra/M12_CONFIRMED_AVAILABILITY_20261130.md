# M12 confirmed-booking availability — 30 November 2026

## Scope and decision

A dated talent search must exclude advertised intervals that overlap the worker’s confirmed assignment. Recovered server filtering checked the listing’s date claims alone. Three real public/authenticated API cases failed before the correction: an assigned day, an overnight assignment from the previous date, and a frozen accepted occurrence in another store time zone.

My engineering decision — confirm or change: interpret public claimed hours in the listing’s state/postcode time zone; interpret confirmed commitments using the existing accepted-occurrence and booking-site authority. Date-only/all-day claims occupy the whole local date. Adjacent intervals are allowed; a released cover assignment is historical and does not occupy time. A malformed relevant commitment fails closed for that worker. Pending offers do not become confirmed assignments. This is a read projection, not a reservation, booking mutation, or new ownership policy.

## Change and privacy

The talent domain passes candidate IDs, internal owner IDs, sanitized public intervals and public location to the existing booking-services port. The shifts domain reads current assignments in one bounded query, resolves their accepted occurrence snapshots, and returns only eligible candidate IDs. Filtering still happens before pagination. The caller never receives booking-site details, assignment IDs, pharmacy names or reasons. The legacy explorer-profile owner fallback remains supported. No listing, accepted terms or retained history is rewritten.

## Verification

- Baseline: four focused API tests, three failures and one passing released-history/other-worker control.
- Corrected source: 50 tests passed under the real Django test runner and isolated retained SQLite database: `talent.test_discovery_booking_conflicts`, `talent.test_discovery_filters`, `talent.test_explorer_api`, `talent.test_public_slot_contract`.
- Added controls include both public-slot aliases, adjacent times, anonymous/authenticated count parity, DST-independent cross-zone frozen times, legacy owner identity, invalid accepted times, and unchanged history.
- An intermediate command used a nonexistent test-module label; that runner invocation failed and is not counted as a pass. The corrected explicit-label command above passed.
- Fresh PostgreSQL, combined integration/architecture and release checks remain separately recorded by the integration lane; this document does not claim milestone or release acceptance.

No push, merge, deploy, production data change, provider call, flag activation or Package C work was performed in this lane.
