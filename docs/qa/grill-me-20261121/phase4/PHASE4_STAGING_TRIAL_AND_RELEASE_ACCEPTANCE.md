# Phase 4: Staging Trial and Release Acceptance

**Status: not started.** The owner separated this work from Phase 3 on 2 December 2026. This document records the boundary; it does not authorize staging or production changes.

## Phase 3 handoff

Phase 3 provides a reviewed engineering candidate on the separate draft PR, exact source commit/tree, decision and role coverage, fixes and regression evidence, browser/simulator/emulator CI, engineering readiness verdicts, and synthetic trial preparation. A local or hosted pass is not evidence of a deployed build, physical device, or real provider.

## Phase 4 acceptance

1. **Designated staging.** Confirm the authorized target, exact deployed backend/web/worker source and images, schema and migrations, isolated synthetic-only database and private storage, and approved sandbox and notification destinations. Stop if identity or isolation is unproven. A staging-domain URL or a green build is not evidence that these preconditions hold.
2. **Controlled trial.** With explicit approval, run the existing five-pharmacy, seven-day synthetic programme; follow the planned role roster and recovery/cleanup checks. Preserve separate test evidence and exception outcomes against the exact deployed source. See the [existing trial plan](../phase3/SYNTHETIC_TRIAL_OFFLINE_PLAN.md).
3. **Physical devices and integrations.** Run actual Android, iPhone and Windows kiosk controls and separately authorized provider/integration verification. Simulators, emulators and synthetic providers do not substitute. Do not send real notifications, touch real personal data, or move real money unless separately authorized and supported by the relevant operating scope.
4. **Final release review.** Independently review the operational evidence, exceptions, recovery and rollback readiness, then record the final senior sign-off recommendation. Final authorization to merge, deploy, pilot or launch still belongs to the owner; naming Phase 4 is not those approvals. Maintain a distinct release verdict for each action.

Use the existing [readiness and isolation evidence](../phase3/PHASE3_STAGING_AND_OPERATIONAL_READINESS.md) as input rather than assuming its earlier rehearsals certify the designated build.
