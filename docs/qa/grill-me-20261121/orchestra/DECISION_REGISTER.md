# Decision register
Source of truth: OWNER_DECISION_LEDGER.md, revised final plan and original owner answers. This is not a replacement or blanket approval.

| ID / source | Checkpoint handling |
|---|---|
| 51 / M14 plan, M14_REMINDER_SLICE | Legacy 12h reminder intentionally retired; keep Celery task registration but no dispatch. 24h/2h reminders are for booked outside occurrences only. Regression maintains real dispatcher consumer contracts. |
| M14 frozen occurrence / approved booking model | My call — confirm or change: when a modern accepted occurrence list exists, use its exact slot/date time; if no matching valid occurrence, fail closed instead of guessing. Preserve existing legacy fallback when there is no snapshot list. Agreed amendments take precedence. |
| M2 logout / account security | My call — confirm or change: existing six Vite logout URLs are terminal session-only routes outside dashboard guards. Clear private state immediately, wait for canonical revocation or existing durable retry before redirect. Remove suffix-based guard exemption. No change to API, cookies, lock, offline queue or rollout flags. |
| 70 / own staff public offers | Preserve manager confirmation and no-fee/no-external-rate semantics; M1 branch stricter attendance backfill exception must not be widened on reconciliation. |
| Two-factor rollout | Keep enrolment disabled; no owner-local flag enablement. |
| B62 / M4 | No historical record deletion or destructive migrations without approval and recovery evidence. |
| M9 ethical market | Preserve release restrictions/disabled entry points. |

Full decision-by-requirement trace is unfinished. No unresolved business policy has been approved or replaced in this session.
