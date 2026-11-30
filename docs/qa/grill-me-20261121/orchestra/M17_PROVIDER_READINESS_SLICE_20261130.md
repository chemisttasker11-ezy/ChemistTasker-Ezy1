# M17 verification providers, security recheck and recovery preparation

**Subsequent source correction:** the findings below describe the historical
checkpoint. The [ON-P03 server-provider integration](ON_P03_SERVER_PROVIDER_INTEGRATION_20261130.md)
now records the implemented Scrapling adapter and selected-source signup route,
with source-specific tests and the remaining browser/deployment proof clearly
separated. This original review is retained as provenance.

This is isolated Package C preparation based on cumulative source
`3bead1c194413e19ce1a244fef28bb653c8d378d`. It is not Full Senior Package
Testing, final acceptance, a deployed staging result, or production approval.
The integration lead retains the consolidated decision/evidence registers.

## Authority and implemented correction

The original `codex-handover/research/answers-all-379.txt` governs this slice:

- **ON-P03:** keep signup independent of the office computer and verify the
  office verifier, Claude and Scrapling backup arrangements.
- **GM26-Q42:** keep access details secure and check configuration before launch;
  retain the existing Azure ID OCR and government-ID deletion requirements.
- **GM26-Q43:** the owner reports prior testing and requires a further check.
  This does not turn a source review or synthetic test into a penetration test.
- **GM26-Q45:** independently recheck B62, B63 and B65 before launch.
- **GM26-Q46:** practise launch and recovery before launch.

The source previously treated every `AHPRA_SOURCE` other than `desktop` as
ScrapingBee. A misspelling such as `scrapling` could therefore invoke a different
provider. `configured_ahpra_source()` now accepts only the two implemented
routes and raises before profile reads, mutation or provider work for any other
value. The existing canonical task, queue, parser, lifecycle fencing and result
application remain the only verification workflow.

Deployment-only Django security checks reject an unsupported provider, a desktop
token digest that cannot match the consumer's SHA-256 comparison, or a selected
ScrapingBee route without its credential. Ordinary test startup does not run
deployment checks. The checks print finite messages and never echo rejected
configuration or credentials.

The new command is read-only and redacted:

```text
python backend/manage.py ahpra_provider_inventory
```

It reports implemented/selected routes, credential presence, office dependency
and configuration errors. It does not connect to the database, Redis, office
computer, Claude or a public provider; queue a lookup; change configuration; or
claim a live verification. Invalid configuration produces a nonzero exit after
the diagnostic JSON. The repository's supported-command allowlist explicitly
includes this command.

## Provider findings that remain open

| Route | Repository finding | Evidence still required |
| --- | --- | --- |
| Chrome extension | Canonical desktop primary; authenticated websocket, bounded queue, acknowledgement/replay and blocked-page handling exist | Exact deployed source, configured office connection, designated synthetic staging request and interruption/recovery evidence |
| Claude bridge | Existing desktop fallback and isolated repair path; fake websocket/CLI controls execute it locally | Authorized desktop CLI/browser setup, availability and failure handoff in the configured environment |
| ScrapingBee | Separate configured source, not an automatic fallback from desktop mode | Whether the designated environment intentionally selects this route; authorized test-only lookup and outage recovery |
| Scrapling | No implemented adapter, dependency or source-selection route found in this candidate | Locate and reconcile the owner-referenced existing deployment/setup, or implement and independently verify the approved missing adapter before claiming coverage |
| Office-independent signup | `desktop` mode enqueues signup checks for the office verifier; its Claude bridge also runs there. The independent ScrapingBee mode is separate | Reconcile the selected deployed routing with ON-P03; prove signup with the office unavailable. No live setting has been changed |

ScrapingBee and Scrapling are distinct products. Historical
`docs/AHPRA_STAGING_DEPLOY.md` records a staging pause of ScrapingBee. This slice
does not assume that historical proposal is the current production setting and
does not re-enable or switch a provider. These are concrete implementation and
environment gaps for the consolidated register, not evidence of success.

## Local evidence and reproducibility

All provider identities, credentials and email recipients in these runs are
synthetic. The PostgreSQL runner uses a dedicated local PostgreSQL 16 cluster
with `fsync=on` and `synchronous_commit=on`, and checks source identity before
and after each cohort. No real charge, refund, provider lookup or email occurs.

| Evidence file in `/workspace/scratch/edcae5380c29/evidence/` | Observed result |
| --- | --- |
| `m17-provider-security-first-pg.log` | 157 tests passed, zero skipped; unchanged source. Includes configuration command/registry, desktop queue/socket/fallback, ScrapingBee contracts, provider/erasure races, government-ID deletion/retry, B62 roster authority, B63 target-bound pairing/downgrade, B65 pricing-preview scope and region delegation |
| `m17-offline-verifier-first.log` | 50 Claude bridge/repair tests passed. Extension script passed 13 parser controls and its registration-number/websocket-URL controls. Fake CLI/websocket and synthetic HTML only |
| `m17-recovery-controls-first.log` | 4 backup reserve tests, 12 inventory-comparison tests and 60 staging deployment safety tests passed as separate cohorts. Deployment subprocesses use fake Docker/curl/git, not a live stack |

The first PostgreSQL run records parent `3bead1c1` and source-delta hash
`07210643bc687778e0d324b76dd2b9e5bcf11d2752bd7c54a370d25f97cf367e`.
The later offline runs include the explicit command allowlist and record full
source fingerprint
`95a356baefb153246de4be67d1338b93b7f0a24408cbfeb3050cdc58dfb7549b`.
Clean exact-commit repeats supersede this pre-commit provenance; the cohorts are
not added into a misleading cumulative platform total.

Reproduce the PostgreSQL selection with the established isolated test settings:

```text
python backend/manage.py test onboarding.test_provider_configuration \
  onboarding.test_ahpra_desktop onboarding.test_ahpra_core \
  onboarding.test_ahpra_test_lookup onboarding.test_account_erasure_fences \
  onboarding.test_gov_id_deletion attendance.test_pairing_client_kind \
  shifts.test_shift_listing_contract workforce.tests.test_roster_admin_capabilities \
  users.test_region_delegation --settings=core.postgres_test_settings --noinput
```

Standalone source-driven cohorts:

```text
python -m unittest scripts.ahpra_verifier.test_bridge scripts.ahpra_verifier.test_review_183_repro -v
node scripts/ahpra_extension/tests/parser.test.js
python -m unittest discover -s scripts -p test_staging_backup_preflight.py -v
python -m unittest discover -s scripts -p test_recovery_inventory_comparison.py -v
python -m unittest discover -s scripts -p test_deploy_staging.py -v
```

The existing F07 production-routing source audit also passed. `pip check` found
no broken requirements in the available test interpreter; that is not a fresh
advisory scan of the candidate's fully resolved production dependency set.

## Operational acceptance inventory

The established Full Senior Package Testing handbook remains the final gate.
The following concrete inventory prepares that gate; no row below is closed by
the local mock or component results.

| Gate | Canonical mechanism / required retained artifact |
| --- | --- |
| Frozen source and ancestry | Final accepted A+B plus reviewed C, exact SHA, PRs and fetched-main ancestor proof; repeat affected gates after any source change |
| Fresh and populated migrations | Actual PostgreSQL migration graph, `makemigrations --check --dry-run`, fresh database and upgrade from an identified baseline; reconcile all additive C dependencies |
| Backup, restoration and rollback | `scripts/rehearse-candidate-recovery.sh`, `core.test_recovery_fixture`, `compare-recovery-inventories.py`: encrypted historical identity, every original application cell, columns, constraints, sequences, paid-checkout reconciliation/reservations and invoice revisions/PDFs; retain both archives/inventories |
| Staging deployment and recovery | Existing deployment script guards, actual designated staging source identity, final backup before writer replacement, health/smoke checks and rollback record; Docker/container and deployed-host evidence remains separate from fake-process tests |
| Production configuration | Existing production-security workflow plus new provider checks: DEBUG/hosts/HTTPS/cookies/HSTS, isolated cache/channel/Celery connections, environment-only secrets, selected provider and read-only redacted inventory. Never include secret values in evidence |
| Dependency risks | Existing exact-source backend runtime audit, independent `pip-audit` against the resolved runtime, container startup/PDF smoke, native patched dependency controls and applicable frontend lockfile audit; retain failures and advisory dispositions |
| External providers | Authorized staging-only Stripe lifecycle/refund/replay, invoice email, SMS, Azure OCR/deletion and AHPRA primary/fallback/offline behavior, with test identities and no live financial operations |
| Devices and UI | Actual Android, iPhone and Windows kiosk; account switch, permission withdrawal, offline/interrupted recovery, larger text, accessibility and all ten UI states. Simulator/component evidence is separate |
| Privacy and support | Reviewed field/audience privacy page, canonical reasoned support actions/history, seven-year financial/minimal identity retention, deletion and session revocation, and every unfinished screen's owner-approved disposition |
| Final owner package | All 18 milestones and 379 answer dispositions, exact hosted/local results, remaining policy/provider/device obligations, migrations, staging/rollback evidence and explicit release approvals |

Docker is not available in this local executor. Native PostgreSQL is available;
a preparatory local synthetic rehearsal may use that engine while retaining the
same canonical fixture/comparison and isolated database guards. Such a rehearsal
must not replace the hosted Docker or deployed staging acceptance gates.

No production environment, administrator record, ID file, external account,
deployment or GitHub A/B ref was modified by this slice.
