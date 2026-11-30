# Explicit AHPRA provider handover correction

## Reproduced defect

The canonical server-provider checkpoint `f412d7541b224dcb911ed692e01cd6b13aabb9b0`
could transfer an active desktop check to a selected server provider. Selecting
desktop again while a ScrapingBee or Scrapling check remained active reused that
old row. Neither desktop worker could claim its server stage, and the serializer's
existing-check guard also suppressed a new desktop request.

Seven new controls ran against that unchanged production source on PostgreSQL
16.14, with `fsync=on`. They produced five failed assertions across four test
methods: the actual submit API for both server sources, repeated requests,
simultaneous handover callbacks, and a real server worker holding Check while
the requesting transaction held User/Profile. The remaining three controls
preserved rollback, current-number and deployment-selection boundaries.

## Correction

An explicitly selected desktop source now defers an existing server check's
handover until after the caller commits. The handover acquires Check then Profile,
rechecks the current account and registration number, finishes the old active
check with an administrative error, and creates or reuses the selected desktop
check. It preserves the clinical verification fields. The existing desktop
extension-presence routing determines extension versus bridge.

The actual submit serializer permits this handover even when the same number
already has a pending server check. Duplicate callbacks serialize on the old
check and produce one current desktop check and one verifier notification.
Rollback does not transfer or dispatch work. A changed deployment selection or
replacement registration number invalidates the deferred request.

Provider errors do not select another provider. Automatic public rechecks remain
desktop-only under the existing ON-P03 scope; this correction changes explicit
source handover only.

## Validation

Command through the local per-exec PostgreSQL runner:

```text
test onboarding.test_ahpra_provider_handover
     onboarding.test_ahpra_server_postgres
     onboarding.test_ahpra_server_providers
     onboarding.test_ahpra_desktop
     onboarding.test_account_erasure_fences
     --settings=core.postgres_test_settings --noinput --keepdb --verbosity=2
```

Result: **80 passed, zero skips, 81.553 seconds**. The cohort includes the seven
new controls and existing lease, duplicate-worker, current-number, erasure,
desktop socket, result and retry controls. Provider responses and outbound
transports use synthetic fixtures. This is not live provider or device evidence.

The new test module must be included in the cumulative Package C hosted gate.

| Evidence | SHA-256 |
| --- | --- |
| `evidence/ahpra-provider-handover-20261201/before.log` | `3d854e938cce3ff615c6836b342c56e2dce654408970953a9265f746c34b9538` |
| `evidence/ahpra-provider-handover-20261201/after.log` | `bc79d944f8282ff5271e97fa807f7dfc68db791c63710013e6c83ae5f40b9f21` |
| `backend/onboarding/test_ahpra_provider_handover.py` | `16a81e4ef3f373fc5302e0b1b412b562f01c9ffabc6e0319f63aec1614cd520e` |

## Recovery comparison review

The preceding `client_profile.0114_ahpra_provider_stages` migration widens
`AhpraCheck.stage` from 9 to 11 characters and leaves existing values intact.
The existing inventory records its data type, nullability and default, which
remain unchanged. The original-column comparison still checks every original
cell value. Character maximum length is not an inventory field. No recovery
comparator adjustment or exception is needed or included in this correction.
The actual migration applied successfully before the local PostgreSQL controls.
