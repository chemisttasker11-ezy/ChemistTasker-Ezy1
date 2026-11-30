# Receiving-manager transfer closeout — 30 November 2026

## Source and scope

Implementation: `dce37068ca0d70a1cfd55d4f2bb53e200d8d2711`, following ordinary-publication/price implementation `ffb86637f8447dfd54c3b735d3fa206e1123c713`.

Owner trace row 309 / GM21-Q13 requires the receiving pharmacy's manager to approve an internal transfer. This change supplies the server decision authority and matching Next/Expo journeys. It does not grant a receiving manager the source owner's ordinary selling authority. Ordinary goods only; Ethical Marketplace gates and policy are unchanged.

## Implemented behavior

- The current verified source owner proposes an available published listing to a distinct verified pharmacy under the same current owner. Duplicate active proposals for the same destination and terms reuse the existing proposal; changed terms conflict. Optional UUID idempotency keys retain the original outcome.
- The current destination manager can approve or decline. The canonical pharmacy authority includes a roster manager or explicitly scoped regional manager; a communications-only assignment, source-only assignment, unrelated owner or revoked manager cannot read or act on that destination's private transfer.
- Approval reserves the listing under the same listing lock used by buyer acceptance and price changes. Two destinations cannot simultaneously commit the same goods. The source owner confirms dispatch, and the destination manager confirms receipt. Each transition requires the current version and writes the actor, acting pharmacy and resulting state to the audit trail.
- Every replay rechecks current actor and pharmacy authority before returning an earlier successful outcome. New-commitment flags prevent new approval; dispatch and receipt of committed goods remain possible. Receiving committed goods is a controlled custody update, so it does not rerun the source account's new-listing eligibility policy.
- A private, non-cacheable paginated inbox and detail endpoint filter current scope before counting or pagination. The source owner sees the proposal form only for eligible pharmacy listings. Next and Expo expose only server-provided actions, prevent duplicate taps, clear protected details on permission refusal and recheck on focus. Late previous-account/session results cannot populate the next session.

Principal source: `backend/marketplace/transfers.py`, `views.py`, `test_receiving_manager.py`; typed shared marketplace contracts and named API methods; Next `features/marketplace/internal-transfers.tsx`; Expo `app/marketplace/transfers.tsx` and seller proposal component.

## Executed verification

| Check | Observed result | Scope |
| --- | --- | --- |
| Full ordinary marketplace on PostgreSQL 16.14 | **83 passed, zero skipped**, 62.632 seconds | Exact committed source shown above; actual migrations, locks and transaction tests |
| Focused new receiving-manager tests | **12 passed, zero skipped**, 8.771 seconds | Included in the later 83; do not add the totals |
| Shared transfer/replay/M4 contracts | **10 passed**, 3 files | Named reads/actions, version and UUID headers |
| Actual Next transfer + existing wizard components | **17 passed** | Authorized controls, duplicate click, refusal clearing, stale account and removed-destination choice |
| Actual native transfer + price + wizard/parity contracts | **32 passed** | Includes same-account new-session isolation, late mutation/read races, focus reauthorization |
| Type checks | Full shared build, Next TypeScript and Expo TypeScript passed | Installed pinned dependencies; no type suppression introduced |
| Strict backend import graph | Passed | 117 module-level edges, 60 delayed edges, zero mutual pairs |
| Patch whitespace | Passed | `git diff --check` |

The 12 new backend tests cover authorized receiving, communications/source/foreign rejection, regional scope loss, replay revocation, duplicate proposal protection, decline without source-selling authority, stale version/current ownership changes, buyer reservation exclusion, atomic audit failure, flags, two concurrent destination managers and a negative control. In that negative control only the common listing lock is removed and two approvals succeed; restoring the lock permits one success and one conflict. This demonstrates that the lock is enforcing the stock invariant.

No new production migration is required. No hosted CI, physical device or independent full-package visual acceptance is claimed by this record.

## Reproduction

From a fresh checkout containing this commit and the integrated disposable PostgreSQL runner, install the pinned backend requirements and use an isolated PostgreSQL binary directory:

```bash
python scripts/run-disposable-postgres.py \
  --postgres-bin /absolute/path/to/postgresql/bin \
  --repo-root "$PWD" \
  --cluster-dir /absolute/path/to/disposable-cluster \
  -- test marketplace --keepdb --noinput -v2
```

The runner prints its exact source commit/tree fingerprint and uses synthetic credentials and a disposable database. The recorded full run reported source worktree fingerprint `013086fccd53f800497b0e39f1967065520acf387c6197d7060e6915e890d04f`.

Client commands, from their respective package directories after building the checkout's own shared-core declarations:

```bash
# shared-core
npm run test:ci -- src/marketplaceTransfers.test.ts src/platformApi.marketplaceReplay.test.ts src/m4Marketplace.test.ts
# frontend_web/landing_next
npm run typecheck
node --test features/marketplace/receivingTransfers.test.mjs features/marketplace/m4Review.test.mjs
# frontend_mobile
./node_modules/.bin/tsc --noEmit
node --test scripts/marketplace-transfers.test.cjs scripts/marketplace-price.test.cjs scripts/m4-marketplace-review.test.cjs scripts/m4-marketplace-step-races.test.cjs scripts/marketplace-new-listings-closed.test.cjs scripts/marketplace-parity.test.cjs
```

Do not use a different checkout's built shared-core types. The raw logs below were scratch execution artifacts; a new checkout must rerun the committed tests and commands rather than assume those paths exist.

## Evidence hashes and retained failed attempts

| Execution artifact | SHA-256 |
| --- | --- |
| Full 83-test PostgreSQL result | `e2693630ce917f9c168e3d432ef5e331d627f5ffc0817f709397c2df26b2b7f7` |
| Focused 12-test PostgreSQL result | `50c36786ca6995700ce472beada7a3de0e31612908d988032e5ad4092eb4be25` |
| Shared contracts | `e17b6dbee4b4713b2e84ba5658a56cda16e9d2f223dd2804489d3ee6feacd7fe` |
| Final Next contracts | `b640254243b3f44f2c57bb142f7983e716d673573b7fefaa5b052f6a281f4e16` |
| Final native contracts | `efb1770ad4335565cea60e508f7c763aac72398fa5beb8a9efcef35584282a85` |
| Next TypeScript | `c78e414d6b3bacf3ae970477f0bd3177f3f906f60573f4fd779c35edb967978e` |
| Native TypeScript, empty success output | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| Strict import graph | `8ad60c24b6729c374dc0c58953b1170c58f01622de982415a34b0020316eef5d` |

Two earlier local checks failed and were corrected without weakening an acceptance gate. Native TypeScript rejected a `maxLength` prop unsupported by the existing `Field` component; input now uses the existing typed change callback with the intended bound (failed log `2917d50e52cd8397d51373fc5bc265eadbc24065cd9ac4930770aebc3c6365eb`). A static contract expected the old account-only component key after session generation was added; it now requires both account and session, and an executed same-user new-session race proves the stronger behavior (failed log `beba14697c0b3100dcfea79a110788da854ce9f013cc649674686e3227bfdf52`). Both subsequent full type/contract checks passed.

## Continuation boundaries

Marketplace terms-change emails, the complete marketplace business-event notification chain, and seller catalogue proposals remain the next scoped implementation work (trace rows 302, 312, 314). This transfer closeout establishes the private recipient authority those notices must use. Row 315 requires integrated Next/Expo parity acceptance across all slices; this record supplies executed component evidence, not a blanket parity or A+B completion claim. Package C remains on HOLD; no main merge or deployment is authorized by this record.
