# Post withdrawal and reopening: client closeout

Date: 2026-11-30. Client lane base: `bfbcacc411938527002d065849cab524a158a1f6`.

## Delivered behavior

The ordinary-post Delete action in the existing Vite and Expo Active Shift cards now opens a current post review. Edit, Share and card expansion retain their existing handlers. A withdrawn post remains visible to its manager with a **Post withdrawn** badge and a **Reopen post** action.

Both controls use the existing authenticated application transport through the new shared `postLifecycle` operation. Opening the review performs `GET /shifts/{id}/posting-state/`; confirming performs another authorized GET before sending the reviewed action, revision, optional note and UUID to the same endpoint. The readonly `Shift.postingState` object is produced by the canonical snake-case-to-camel-case shift mapper. No duplicate fetch or serializer was introduced.

The review explains that withdrawal removes an unconfirmed post from discovery and closes its pending interests and offers. Reopening preserves the post identity and requires fresh worker consent. Confirmed bookings, roster work and payment-owned posts retain their backend conflict protection. No cancellation, payment, date editing or award behavior is implemented by this client control.

An unconfirmed response retains the exact request UUID, action, expected revision and note across closing and reopening the dialog. A retry first checks current authorization and then sends that same body. The backend's replay response is the current post state: if another manager has since reopened the post, the UI reports that current state and does not claim another withdrawal occurred. A deterministic conflict requires a new review; no mutation retries automatically.

Both clients fence retained handlers and late responses by active account object, user, session generation, shift, focus, operation generation and mounted state. Unauthorized reads clear private state. Parallel confirmation taps issue one mutation. The existing unsaved-changes guard mounts only while a real dialog is open, so closed cards do not register competing Vite navigation blockers. Optional notes are capped at 1,000 trimmed characters and reject unsupported control characters.

## Notification contract

`shift_post_withdrawn`, `shift_post_reopened` and `shift_interest_withdrawn` use only the persisted `/dashboard/alerts` destination, mapped to `/notifications` on Expo. Existing Vite AlertsPage, native inbox and native root cold-start handling re-fetch the receipt and check its ID, exact event family and current session before navigation. Arbitrary URLs and future `shift_post_*` kinds do not fall through to legacy or generic shift navigation.

No delivery engine, push listener, backend migration or provider action is added by this client slice.

## Verification

All runs used `env -u NODE_PATH`. Source was frozen during the final cohort. The opening and closing hashes cover all 4,778 tracked and untracked nonignored source files, including the new implementation and tests:

`232d1afa3586ba99754d492ef238d49e16242e60802435a124ecfdf718cbe908`

This report was added after the frozen checks completed.

| Check | Result |
| --- | --- |
| Shared TypeScript build | Passed |
| Shared post lifecycle transport, nested mapper and exact public API ownership | 29 tests passed |
| Actual Vite/Expo post controls, actual Vite card integration and Vite persisted alert handlers | 49 tests passed, no skips |
| Native root receipt handling, native inbox and actual Active Shift card regressions | 63 tests passed, no skips |
| Full Vite application type check (`tsconfig.app.json`) | Passed |
| Full Expo application type check (`tsconfig.json`) | Passed |

The first strict ownership run found a missing explicit `src/api.ts` re-export. The re-export was added to its existing domain-owned barrel; the full exact ownership/count gate remains intact and passed in the frozen run.

The new actual-control tests cover optional notes, fresh revision checks, wrong-shift responses, double taps, uncertain results, exact retry bodies, an older receipt after a later reopening, denied focus refresh, stale handlers, account/session changes, unmount, and roster/confirmed/payment conflicts. The card tests exercise real component output and callbacks: the Delete action is absent, lifecycle controls receive the current shift state, and successful changes refresh the exact tab and active list while Edit/Share/expansion remain functional.

Commands, from the repository root unless a client working directory is noted:

```sh
env -u NODE_PATH npm --prefix shared-core run build
env -u NODE_PATH npm --prefix shared-core run test:ci -- src/domains/shifts/postLifecycle.test.ts src/domains/domainContracts.test.ts
env -u NODE_PATH node frontend_web/node_modules/typescript/bin/tsc --project frontend_web/tsconfig.app.json --noEmit
env -u NODE_PATH node frontend_mobile/node_modules/typescript/bin/tsc --project frontend_mobile/tsconfig.json --noEmit
```

From `frontend_web`:

```sh
env -u NODE_PATH node --test src/features/shifts/postLifecycle.test.mjs src/pages/marketplaceAlerts.test.mjs
```

From `frontend_mobile`:

```sh
env -u NODE_PATH node --test scripts/marketplace-notifications.test.cjs scripts/m5-active-shifts.test.cjs
```

Local evidence: `/workspace/scratch/08e399605b90/evidence/post-lifecycle-ui-{build,shared,web,native}-final.log`, the two `post-lifecycle-ui-*-types-final.log` files and `post-lifecycle-ui-source-{before,after}.json`.

## Integration boundaries

This commit has no requirements-UI prerequisite. Integrate alongside the separately owned backend post-lifecycle implementation. Preserve newer requirements, correction and booking-note notification families when combining the additive notification helper branches; in particular, preserve the `offer_requirements_*` and correction-family early rejection in the generic native shift resolver. This slice adds corresponding rejection for `shift_post_*` and `shift_interest_withdrawn`.

The two Active Shift card files also receive booking-note controls in another lane; retain those imports/mounts alongside this action replacement. Merge the new `postLifecycle` entry additively with newer shared API operation exports, public export ownership and the exact ownership test map.

Register `frontend_web/src/features/shifts/postLifecycle.test.mjs` in the hosted client behavior gate. The other changed client tests already have hosted registration. Backend behavior, PostgreSQL races, migration ordering, the merged application cohort and hosted results remain the integration owner's gates; they are not claimed by these client-only runs.
