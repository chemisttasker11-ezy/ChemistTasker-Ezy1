# M3 proprietor continuation — 30 November 2026

## Implementation scope

Recovered the previous uncommitted nomination/verification work without editing its original worktree. Finished optional proprietor nomination on Vite and the Next-owned Vite dashboard journey plus native pharmacy setup/detail. All clients use shared-core contracts and the same backend action. A fresh nomination row invalidates replaced identities; OTP values are hashed, attempt counters persist on failure, resend and code verification are serialized, and permission is re-read when actions execute. Existing AHPRA desktop and queued verification services remain the register decision owners. Queued results and their initial clearing step cannot overwrite a newer request. The SMS provider implementation is shared with login OTP and retains the existing safe provider-status logging contract.

Fixed five failing recovered client contracts: a denied write now removes the private record and controls on web/native; native blocks offline actions; both clients show slow-request feedback. Session/pharmacy changes reject stale results and duplicate taps remain single-flight. Pharmacy responses include private/no-store cache directives. A misleading verified flag without current General/Registered evidence cannot produce a verified badge.

The optional/mandatory distinction is recorded in the current `DECISION_REGISTER.md` section, with the exact GM-03-Q07 versus revised decision-18 conflict. Existing pharmacy creation works with no nomination and dispatches no proprietor provider calls. No new marketplace approval precondition, role grant, rollout flag, or production gate was added.

## Local evidence

| Check | Result and limits |
|---|---|
| Current proprietor/organization/AHPRA/OTP regression | 149 run, 147 passed and 2 PostgreSQL-only concurrency cases skipped on SQLite; no failures. Real Django runner, isolated retained database. |
| Earlier fresh PostgreSQL combined scope | 229 run, 228 passed and 1 error. The sole error was the recovered compulsory proprietor marketplace gate, loaded before its removal; current-source SQLite regression covers the corrected marketplace behavior. Both proprietor concurrency cases, roster retention/leave races, and recovered talent tests passed here. This earlier run is not labelled a full pass. |
| Current shared client regressions | 22/22 passed across 5 test files, including the 10 proprietor cases. |
| Shared-core build | Passed. |
| Web and native TypeScript | Both exited 0. |
| Migration model-state drift | `makemigrations --check --dry-run` passed with no changes detected. |
| M12 confirmed availability | Separate commit and evidence in `M12_CONFIRMED_AVAILABILITY_20261130.md`: 50/50 real API/slot/discovery tests. |

Current Django labels: `organizations.test_proprietor_verification organizations.test_pharmacy_create_idempotency organizations.test_explorer_admin organizations.test_pharmacy_profile_contract onboarding.test_ahpra_desktop onboarding.test_ahpra_core users.test_account_security_contract users.test_delivery_resilience`.

Client labels: `src/domains/organizations/proprietorClients.test.ts src/domains/talent/discoveryClients.test.ts src/domains/talent/discoveryControls.test.ts src/domains/workforce/coverClients.test.ts src/domains/workforce/leaveStaffing.test.ts`.

Earlier PostgreSQL labels additionally included `workforce.tests.test_cover_vacancies workforce.tests.test_leave_roster_concurrency workforce.tests.test_leave_staffing workforce.tests.test_assignment_protection workforce.tests.test_pr201_roster workforce.tests.test_publication_contract workforce.tests.test_roster_escalation workforce.tests.test_roster_escalation_lock talent.test_discovery_filters talent.test_explorer_api`.

## Remaining acceptance

The integration lane owns the fresh final-source PostgreSQL run and cumulative architecture/client/export manifests. Native TSX contracts do not establish physical-device usability. Real SMS delivery and the AHPRA verifier/provider must be exercised in the separately authorized acceptance environment; no real provider messages or production data were used here. Mandatory nomination/contact policy still needs an owner decision. A+B release acceptance is not claimed and Package C remains on hold.

Fresh migrations were slow in this environment because Django repeatedly renders historical models; captured stacks showed state/model rendering, not a database lock. A diagnostic repeated-stack process exited by signal 11 and is not counted as test evidence. The full PostgreSQL runner completed independently. Its test database was dropped normally; the final SQLite fixture is retained only for isolated test reuse.
