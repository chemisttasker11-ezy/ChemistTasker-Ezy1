# Claim response parent and current-owner correction

The existing owner claim response is preserved: a pending claim may be accepted or rejected, acceptance closes competing claims, and terminal responses cannot be changed. No ownership-transfer or membership-consent policy is added.

Real HTTP PostgreSQL controls reproduced four incorrect successful responses on the cumulative recovered source: a captured old owner could accept, an inactive cached owner could accept, a stale acceptance overwrote an actual HTTP rejection, and a changed pharmacy organization was overwritten. A fifth control showed that the original response never acquired the organization parent lock; the existing allowed-owner control passed.

The correction acquires all captured claim organizations, the booking scope and a strong pharmacy parent lock before sorted affected User locks and claim rows. It checks the fresh owner/account, pharmacy organization, complete claim-parent set and pending state after waits. A new parent set requires reload rather than a late parent lock. Serialization uses the fresh claim and owner.

After correction, all 19 real PostgreSQL controls passed with zero skips: six new claim/foundation controls plus all 13 existing pharmacy-access characterization controls. The new actual organization-lock wait refused a subsequently deactivated owner. Baseline and corrected logs are retained as `claim-foundation-before.log` and `claim-foundation-after.log`. This checkpoint covers claim responses; creation fencing, permanent foundation evidence and private notification delivery remain part of the subsequent integration.
