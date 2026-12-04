# A+B agreed-terms copies and delivery

Continuation baseline: draft PR #280, `30facc8bf663f983959ac373a7c3810d45ff3473`. This is a focused implementation and verification addendum for Light Senior Review. It does not approve A+B, Package C, merging into main, deployment, real inbox delivery or installed-device acceptance.

## Owner-answer reconciliation

| Original answer | Previous evidence | Added implementation | Remaining acceptance |
| --- | --- | --- | --- |
| 153 / GM14-Q06: generate agreed terms for both parties, downloadable PDF and email | Accepted terms and booking snapshots existed; automatic PDF/email copy not located | Immutable, versioned copies captured in the consent transaction; authenticated PDF and version history on Vite and Expo; durable email intent for the worker and currently authorized pharmacy managers; accepted amendments and reduced-date consent create new versions without replacing history. | Integrated browser/native journeys and configured email-provider acceptance. No invented historical consent or direct staff employment agreement. |
| 086 / anonymous pharmacy identity until booking confirmation | Existing visibility rule and confirmation boundary | The same current disclosure rule now protects agreement list, PDF and email. An anonymous offer awaiting payment retains an email intent without revealing pharmacy identity or consuming retries. Losing, cancelled and withdrawn cases never turn the stored snapshot into disclosure authority. | Included in final integrated acceptance, alongside the existing anonymous-posting journeys. |
| 074 / private posting drafts; 143 / payroll download | Focused SQLite and client checks in the earlier business addendum | Three genuine PostgreSQL draft races added; all existing draft and frozen-payroll cases also rerun on PostgreSQL. | Browser/native acceptance remains distinct from service and component tests. |

The original three owner-answer trace documents and their classifications remain historical. This addendum records changed evidence rather than recalculating completion percentages.

## Data and consent boundary

`BookingAgreement` stores a frozen safe subset of the accepted engagement terms, accepted occurrences, booking site, consent timestamp and recorded amendment versions. The agreement hash identifies that complete snapshot. The model belongs to the existing `client_profile` migration owner, with migration `0102_booking_agreement.py` following private drafts in `0101`.

`record_booking_agreement` runs inside the existing acceptance, reduced-date decision and mutually accepted amendment transactions. A rollback leaves no PDF record or delivery intent. Repeated acceptance of the same source terms returns the existing copy. An unaccepted offer or a direct staff roster allocation without newly accepted terms does not produce a fabricated agreement. Existing historical offers are not backfilled from current profile data.

An accepted amendment creates another immutable copy. Where an older booking has no previous PDF, the first copy includes the other occurrences' recorded agreed changes and the saved booking site. Changing a live pharmacy name, rate, worker profile or location cannot rewrite a captured document. The safe document fields explicitly exclude TFNs, bank accounts and private superannuation member identifiers.

Primary sources: `backend/shifts/agreement_models.py`, `agreements.py`, and the existing `offers.py`, `booking_amendments.py`, `reduced_dates.py` consent paths.

## Current authority and privacy

Both authenticated endpoints send `Cache-Control: private, no-store`. Workers can access their own accepted agreements; active pharmacy managers are checked against current management authority on every request. Another worker, an unrelated manager and a revoked manager receive no copy. Current anonymous-pharmacy visibility is checked centrally by `agreement_access`, using the established `should_mask_shift_pharmacy` rule.

The email worker checks the same current party, mailbox and disclosure authority before preparation and again immediately before its durable SMTP claim. The stored snapshot alone never authorizes sending. Tests cover a genuine anonymous acceptance followed by the real manager confirmation endpoint; the unconfirmed and losing workers receive neither pharmacy details nor a PDF. A separate test cancels the worker's real assignment during PDF preparation and verifies no SMTP attempt and subsequent PDF refusal.

On both clients the list and every asynchronous download are fenced by account, session and shift. Previous-account names disappear immediately when scope changes. Late bytes cannot become a browser download or native share. Native temporary files are removed after sharing. A revoked PDF request clears the stale list rather than exposing an old cached file.

Primary sources: `backend/shifts/agreement_views.py`, `agreement_delivery.py`; `shared-core/src/domains/shifts/agreements.ts`; both `BookingAgreements.tsx` components and their active, awaiting-review, assigned and booked-shift integrations.

## PDF and email behavior

The PDF uses the existing WeasyPrint dependency and an autoescaped local template. All external resource fetching is denied. It identifies the agreed role, engagement, settlement, parties, location, dates, rates, recorded changes and accepted notices. It does not invent missing breaks, alter legal wording, calculate payroll entitlements or represent itself as an invoice or payment receipt. Both pages of a synthetic amended-booking sample were rendered to images and visually checked for clipping, readable tables, notices and page numbering.

`BookingAgreementDelivery` is an independent typed durable delivery ledger. The email task is routed to the email queue and scheduled every minute. Preparation failures can retry up to five attempts; anonymous awaiting-confirmation deferrals do not consume those attempts. A committed `sending` claim precedes SMTP. Concurrent tasks cannot claim the same message, and an uncertain provider result or process loss after the sending claim is retained as `uncertain` for operator reconciliation rather than automatically sending another copy. No real email was sent during these checks.

Primary sources: `backend/shifts/agreement_documents.py`, `backend/templates/shifts/booking_agreement.html`, `backend/shifts/agreement_delivery.py`, `backend/shifts/tasks.py`, and the additive route/beat entries in `backend/core/settings.py`.

## Verification and source boundary

Each row is a separate run; overlapping runs must not be summed into a project total.

| Check | Observed result |
| --- | --- |
| Final PostgreSQL business run: private drafts, genuine draft races, agreed terms, concurrent email claim, frozen payroll | **32 passed, zero failures/errors/skips** |
| Existing booking policy, shift action, task routing, architecture ownership and module-size groups | 203 run: 196 passed, 7 existing PostgreSQL-only skips under SQLite, zero failures/errors |
| Agreement transport and real web/native control tests | 8 passed |
| Agreement plus reviewed private-draft/payroll client controls | 24 passed across four files |
| Existing native active/assigned shift-board tests | 50 passed |
| Shared-core build, full mobile TypeScript, full Vite application TypeScript | Passed |
| Migration drift and whitespace checks | Passed |
| Synthetic two-page PDF rendering and visual inspection | Passed |

The final PostgreSQL source was held stable throughout the run. The portable runner recorded parent commit `1db685b2e98baf88374b50760319e777e1517075` and complete worktree digest `31309dffe14765aeba30967729df9e1582208e98658e95cd0e2994ee04c1dec6`. The code was uncommitted at that run boundary; this addendum and the draft/payroll evidence update were written afterwards. The run completed all 32 cases in 10.259 seconds using the migrated disposable PostgreSQL test database. Expected negative-control logs include deliberately refused requests, preparation failures and uncertain provider outcomes; the runner finished `OK`.

### Portable reproduction

Install the repository-pinned Python and client dependencies. The runner supplies disposable synthetic settings and never uses a production database or real provider. Point `--postgres-bin` at an installed PostgreSQL server bin directory and use a fresh writable cluster directory:

```bash
python scripts/run-disposable-postgres.py --postgres-bin /path/to/postgresql/bin --repo-root "$PWD" --cluster-dir /tmp/chemisttasker-business-pg -- test shifts.test_posting_drafts shifts.test_posting_drafts_postgres shifts.test_agreements shifts.test_agreement_delivery_postgres workforce.tests.test_payroll_export --verbosity=2 --keepdb --noinput
```

The portable runner was introduced on the integration branch by `c498b6ec`. When reviewing this isolated commit before integration, use that same repository-owned runner with `--repo-root` pointed at the review checkout. None of the tests or final evidence depends on retained workspace helper files or raw logs.

With the synthetic environment from the existing CI workflow, the supporting commands are:

```bash
python backend/manage.py test billing.test_posted_booking_policy shifts.test_shift_actions_contract core.test_task_contracts core.test_backend_ownership_boundaries core.test_module_size_ratchet --settings=core.contract_test_settings --noinput
python backend/manage.py makemigrations --check --dry-run --settings=core.contract_test_settings
env -u NODE_PATH npm run test:ci --prefix shared-core -- src/domains/shifts/agreements.test.ts src/domains/shifts/agreementClients.test.ts src/domains/shifts/privateDrafts.test.ts src/domains/workforce/payrollClients.test.ts
env -u NODE_PATH npm run build --prefix shared-core
env -u NODE_PATH npm exec --prefix frontend_mobile -- tsc --noEmit -p frontend_mobile/tsconfig.json
env -u NODE_PATH npm exec --prefix frontend_web -- tsc --noEmit -p frontend_web/tsconfig.app.json
node --test frontend_mobile/scripts/m5-active-shifts.test.cjs frontend_mobile/scripts/m5-assigned-boards.test.cjs
```

CI should include the two explicit PostgreSQL labels, `shifts.test_posting_drafts_postgres` and `shifts.test_agreement_delivery_postgres`, in a PostgreSQL job. Those genuine row-lock tests deliberately skip on SQLite. The general `shifts.test_agreements` module runs on both database engines.

### Corrections retained in this record

An initial Vite type check identified an import of a session helper that was not part of the public shared-core export. Both components now use the established public `getApiConfig().getSessionGeneration` callback, and the full application type check passed. Before commit, source review identified that an anonymous accepted-but-unconfirmed offer's frozen terms include a pharmacy identity. The original agreement implementation was therefore corrected to consult current canonical disclosure authority, and the final PostgreSQL run includes unconfirmed, confirmed, losing and cancellation-during-preparation cases. Earlier green tests are not represented as proving that later privacy correction.
