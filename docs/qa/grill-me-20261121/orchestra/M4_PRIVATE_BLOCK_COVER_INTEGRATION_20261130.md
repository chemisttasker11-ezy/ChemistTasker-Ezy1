# Private preference and retained cover history integration

## Finding and scope

Reviewed cumulative Package A+B at `3a9a9b3` after integrating the roster history and private worker preference changes. A released internal assignment still matched the private preference policy's existing-assignment exception. When R06 reused the same shift and slot for outside cover, an authenticated public list could therefore rediscover that opportunity for the blocked former worker. New-work admission still refused it; this was a discovery inconsistency, not a demonstrated booking or payment bypass.

The pharmacist and other-staff internal dashboard community exclusions also treated a retained assignment as current staffing. Their replacement now uses a subquery scoped to the same worker and current assignment row, avoiding the unrelated-row behavior of a negated multi-valued join.

## Correction

- Fresh opportunity and action queries preserve current assignments and worker-accepted offers, excluding released cover records from the assignment exception.
- Only the shift detail `retrieve` action explicitly preserves a worker's historical assignment access. It survives membership removal and later dedication of the reused cover shift to another worker. It does not authorize lists, applications, saves, new offers or acceptance of pending offers.
- The worker roster detail remains the retained assignment record, including its original rate and released marker. Unrelated users receive 404. No private preference field or reason enters worker responses.
- Existing current bookings and accepted offers retain access. Roster data, canonical fulfillment and payment amounts are unchanged.

The owner-pharmacist target correction in `3a9a9b3` was also reviewed. The explicit `OWNER` / `OwnerOnboarding.PHARMACIST` case matches existing booking credential policy; existing preferences remain removable after a role change. This does not add new target eligibility for organization or manager accounts with stale professional profiles. The separate pre-existing owner offer-list UX limitation is not asserted fixed by this change.

## Evidence

The new `ratings.test_private_block_cover` contracts use real HTTP routes, persisted private preferences and the canonical roster escalation service. The unmodified `3a9a9b3` source failed four assertions across the discovery, historical detail and two dashboard role cases. New-work admission and active booking controls already passed.

After correction, the isolated SQLite run executed **121 tests: 114 passed, 7 PostgreSQL-only concurrency tests skipped**. Labels:

```
ratings.test_private_block_cover
ratings.test_private_blocks.PrivateWorkerBlockTests
dashboards.test_worker_personalization
shifts.test_shift_actions_contract
workforce.tests.test_roster_escalation
```

Logs: `/workspace/scratch/54e19c3ff692/workforce-evidence/integration-cover-before.log` and `integration-cover-final.log`. The runner uses a private copied synthetic database and forbids raw Stripe HTTP. No migration was changed. Root integration must run these affected contracts on its independently migrated PostgreSQL database; SQLite results do not prove row-lock behavior. No production or provider acceptance is claimed.
