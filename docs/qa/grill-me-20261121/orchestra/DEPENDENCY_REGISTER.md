# Dependency register — Package A checkpoint
Authoritative dependency source: ../codex-handover/plan/GRILL_FINAL_PLAN_2026-11-26.md, waves table near lines 828–832; CODEX_HANDOVER.md.

| Dependency | Consumer | Required contract / gate |
|---|---|---|
| M1 | M14 | Booked-event semantics, frozen external occurrence, no reminder for unpaid/internal roster |
| M1 | M5/M6/M7/M11/M15/M18 | Open-until-paid, confirmed reservation/occurrence/engagement, payments and refund idempotency, booked event; M11 outside cover also needs M5 |
| M2 | M18 | Shared-core authentication, logout cleanup, account isolation, native secure storage |
| M3 | M10/M11 | Actual attendance and manager-approved timesheet vs planned roster; no invoice conflation |
| M4 | M13/M5/M11 | Pharmacy setup, membership tiers, manager and tenant authority, invitations |
| M10 | M11 | Effective employment, contracted hours, approved leave disposition and cover validation |
| M5/M6 | M8 | Posting/fees; cancellation service then completes M4 paid-booking removal |
| M7 | M12 | Ratings/reliability precede talent; M7 reliability display needs M8 incident data |
| M11/M1/availability | M16 | Calendar integration |
| All | M17 | Integrated release acceptance |

M14 delivery remains owned by notifications; shifts decide and emit booked events. Preserve internal/posted, timesheet/invoice, invite/link, own staff/favourite/group/public/Explorer distinctions. No circular private helpers, API bypass, duplicate auth. These are dependency statements, not evidence of implemented behavior.
