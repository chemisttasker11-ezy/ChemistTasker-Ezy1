# Standalone leave accrual runner and read controls

This follows engine commit `27ce1ce4`. It adds one bounded hourly Celery entry and a development/operator command, without activating a production deployment or creating payroll/provider configuration.

## Completed service and current authority

`workforce.tasks.post_due_standalone_leave_accruals` reviews at most 100 initialized national-catalog accounts per task and queues the next numeric account cursor. `python manage.py accrue_standalone_leave --limit 100 --after-account-id 0` runs one explicit bounded page. Accounts without the supported catalog or a certified opening are not silently activated.

For each selected account, the runner resolves the pharmacy's current owner and invokes the same foundation/user/membership/policy/account lock path and current `POST_ACCRUAL` authority as an interactive operation. It posts only service completed before the pharmacy's local midnight. The exact source cursor prevents duplicate service when tasks overlap or when an administrator already posted a later instant manually. EXTERNAL mode never posts a standalone credit.

Missing source selection, changed employment evidence, unavailable ordinary hours, inactive authority and other source problems become an append-only `LeaveAccrualRun` review outcome. The runner records an account ID, through instant, optional resulting ledger-entry ID, stable code and bounded explanation; it does not guess quantities. Latest outcomes are available to the scoped administration screen. A task failure does not replace a prior ledger fact.

## Protected absence and existing promises

A later protected or qualifying unpaid absence is not denied because it reduces the projected funding of an already approved future ordinary leave request. The ordinary approval engine continues to recompute all chronological obligations before accepting another balance-controlled request. The runner also recomputes those obligations, retains any service already earned, and records `LEAVE_BALANCE_INSUFFICIENT` for administrative review. Existing approvals are not silently cancelled and signed advance capacity is not invented. The UI exposes the retained entry and the funding review separately.

## Additional source and presentation fixes

- Certified employment now retains the verified pharmacy time zone. A later timezone change or an accepted occurrence with a conflicting retained site zone requires dated ordinary-hours evidence.
- New-request estimates normalize source instants to UTC, including projected obligation dates. The quote from a just-created offset-dated request now agrees with the locked database representation on approval.
- The administration state supplies bounded account identities/revisions to explicitly permitted writers without disclosing balances when `READ_BALANCES` was not granted.
- Current designation revisions are queried independently of the selected history page. Owner administration can page historical grants and existing pharmacy administrators; a user with no Membership can still be selected through their current PharmacyAdmin relationship.
- Initial administration reads omit ledger history. The existing own-worker or authorized manager read path opens bounded account history on demand. Export remains the complete bounded stream from the earlier increment.

## Verification

- **30/30 PostgreSQL 16.14 tests, zero skips**, 21.004 seconds: standalone calculations and source guards, five scheduled-runner cases, and four actual separate-connection controls. The fourth concurrency control runs two overlapping scheduled jobs and observes one daily credit.
- **12/12 administration HTTP/PostgreSQL controls, zero skips**, 2.349 seconds, including a designated writer without balance-read access and current-grant revision independent of history pagination.
- Backend import graph and reviewed baseline checks pass: **132 module-level edges, 66 delayed edges, zero mutual pairs**. No `client_profile` behavior or new cyclic dependency was introduced.
- Logs are `leave-final-engine-pg.log`, `leave-admin-ui-pg.log`, and `leave-import-graph.log` in the isolated development workspace.

The separately implemented web/Expo client controls pass their focused compiled-component tests. Native installed acceptance is still a distinct gate; these results are not a claim of installed-native leave or GPS success. Generic reversal of approved/taken national-account leave remains intentionally restricted until a canonical withdrawal/correction can update leave state and staffing safely in the same transaction.
