# Versioned account agreements — A+B continuation

Owner answer **371 / GM26-Q41 (M2/A)** now has explicit, per-account version evidence across Vite, Next and Expo. This records an implementation and focused verification slice, not a legal opinion, revised legal policy, A+B completion or production approval. Package C remains on HOLD and PR #280 remains draft.

## Behavior and source

`shared-core/src/domains/auth/legalDocuments.json` archives the existing published Terms of Service and Privacy Policy wording. The existing effective dates remain 15 June 2025 and 15 January 2026; version identifiers are `2025-06-15.1` and `2026-01-15.1`. The readable sections were consolidated from the existing migrated public pages, with whitespace normalization. No new legal clauses or automatic claim of owner/legal approval is introduced.

The public document endpoint returns the current versions and their archived text. Both web registration surfaces and Expo load that response before enabling consent. Links name the version being accepted, and failed or incomplete loading cannot submit an inferred version. A stale registration request is rejected with instructions to reload and review. Older clients that cannot present and submit versions must update; their old boolean is not converted into invented evidence.

`users/legal.py` locks the account and records one `LegalAgreement` per account, document and version. Each receipt contains the document snapshot, SHA-256, acceptance time and source. An exact retry preserves the original receipt and time. A changed version requires another explicit choice; changing content under an existing version is refused. The history GET also checks the stored digest before claiming that current wording was accepted. Receipts are read-only in Django admin and protected from ordinary instance mutation; no database-administrator tamper-proof claim is made.

Existing accounts retain their original `accepted_terms` fields. Migration `users/0010_legal_agreements.py` does not guess which old documents they saw. Account settings show the distinction and provide a deliberate agreement action. The server binds the write to the authenticated account; supplied other user IDs cannot select a recipient. APIs return private agreement history with `no-store`.

Web and native panels fence delayed loads and saves by account lifetime and generation. A completed request from an earlier account cannot overwrite new history, display an old error or release a later account's in-flight save. Reload clears consent. Native document links allow only the constrained legal-version query through the existing in-app browser helper.

The backend Docker image copies the same canonical manifest. New policy wording must be added as a new archived version rather than replacing existing content. Substantive policy review remains distinct from this technical receipt mechanism.

## Focused verification

| Verification | Observed result |
| --- | --- |
| Legal, signup, account-security, newcomer and manager-onboarding suite on PostgreSQL 16.14 | 69 passed, zero failures or skips |
| Equivalent SQLite contract suite | 69 passed; overlapping coverage, not an additional project test count |
| Actual web/native agreement panels and shared loading hook | 12 passed: consent, shown versions, single flight, retry, new version, account change, delayed completion and query-only archived-version navigation |
| Shared document archive/version helpers | 2 passed |
| Native legal links and existing auth/editorial contracts | 21 passed |
| Vite application TypeScript (`tsconfig.app.json`), Next TypeScript, Expo TypeScript | Passed |
| Vite and Next production builds | Passed |
| Backend ownership and module-size ratchet | 18 passed |

The initial Next typecheck used an older installed shared-core artifact and correctly failed on missing exports. Rebuilding, packing and installing the package with the repository helper resolved it. The first Expo typecheck found an incorrect custom-button prop; that was corrected to the component's `label` interface. Initial PostgreSQL runner setup attempts failed on unsupported Unix sockets and an unavailable psycopg2 import; the reusable runner uses TCP children and the pinned psycopg3 dependency. These setup failures are not counted as successful checks.

Independent Light Senior Review found and corrected two further issues: the history GET now refuses changed content under an existing version, and archived-document pages follow router-observed query changes without requiring a remount. Both have executable regression assertions.

The component tests found an account-switch race in the first implementation: an old save could release a later session's busy flag. The final panels clear the new scope explicitly and fence both success and finalization by generation. Regression tests exercise the old/new overlapping requests.

## Fresh-checkout reproduction

Install the repository-pinned Python and JavaScript dependencies. The reusable `scripts/run-disposable-postgres.py` takes a PostgreSQL bin directory, initializes a private synthetic cluster and starts the server and Django command together. It prints the commit and a hash of the actual non-ignored worktree, so local edits are not misrepresented as a clean commit test. No provider credentials or prior workspace database is required.

```bash
python scripts/run-disposable-postgres.py --postgres-bin /path/to/postgresql/bin -- test users.test_legal_agreements users.test_gm01_auth users.test_account_security_contract talent.test_newcomer_rules organizations.test_pharmacy_manager_onboarding --noinput
npm run build --prefix shared-core
npm run test:ci --prefix shared-core -- src/domains/auth/legal.test.ts
node --test frontend_web/scripts/legal-agreements.test.mjs
node --test frontend_mobile/features/explore/webLinks.test.mjs frontend_mobile/scripts/w8-legal-and-editorial.test.cjs frontend_mobile/scripts/gm01-auth-clients.test.cjs
npm exec --prefix frontend_web -- tsc --noEmit -p frontend_web/tsconfig.app.json
npm exec --prefix frontend_mobile -- tsc --noEmit -p frontend_mobile/tsconfig.json
npm run typecheck --prefix frontend_web/landing_next
npm run build --prefix frontend_web
npm run build --prefix frontend_web/landing_next
```

After changing shared-core, use the existing packed-artifact installation workflow before consumer checks. An optional empty `--cluster-dir` preserves a synthetic test schema for `--keepdb`; a nonempty unmarked directory is refused. The runner fixes test settings and local database parameters, leaves fsync/synchronous commit enabled, shuts its server down on completion and never targets deployment databases.

Hosted verification on the newly published cumulative head and installed-device acceptance are still separate gates. The historical owner-answer trace is preserved; this addendum supersedes only the missing version-evidence criterion in row 371.
