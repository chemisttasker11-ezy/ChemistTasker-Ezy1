# Ordinary catalogue suggestions — continuation closeout

Owner source: answer row 314 / `GM21-Q18`, plus web/native parity row 315, in `codex-handover/research/answers-all-379.txt`. This extends the existing ordinary marketplace; Ethical Marketplace remains disabled under the retained owner decision.

## Implemented behavior

Eligible sellers can submit a non-medicine product suggestion with its category, optional barcode, source of information and explicit sharing-rights attestation. Suggestions remain private to their submitting account and start pending. Platform staff need the actual catalogue-change permission to approve or reject a current version with a reason. The review operation records the actor and decision in the audit; the admin actions use that same operation. Draft review notes are hidden from submitters until a decision is recorded.

The additive migration preserves existing catalogue rows. New suggestions receive a canonical key; legacy unkeyed rows are compared using the same Unicode, whitespace and case normalization. Category locking and database constraints prevent simultaneous duplicate suggestions, including identical barcodes. Exact lost-response retries recover the original suggestion; reusing a request key with different details conflicts.

Pending, rejected, medicine, inactive-category and wrong-category products cannot be attached to an ordinary listing. Approved barcode lookup now carries the catalogue reference into the real Next and Expo listing submissions. Publication checks approval again. The new account-scoped suggestion pages support submission, private paginated status/review history, offline retention, single-flight writes and exact-payload retry after an uncertain response. They clear protected results across account changes; Expo also rechecks after focus changes.

## Light Senior Review and evidence

The initial 10-test cohort failed before the proposal API existed. After implementation, 44 PostgreSQL tests passed across catalogue proposals, ordinary publication and replay, with `unchanged=True` recorded by the isolated PostgreSQL 16 runner. The new catalogue module contributes 12 tests, including a real two-seller duplicate race.

Independent review found a legacy normalization gap: an approved name with repeated whitespace or compatibility Unicode could bypass the new-key duplicate check. The implementation now compares unkeyed legacy rows canonically, and a regression proves no duplicate is created without changing existing identifiers.

| Verification | Result | Evidence filename |
| --- | --- | --- |
| Initial missing-path control | 10 failed before implementation | `catalogue-before.log` |
| PostgreSQL proposals, publication and replay | 44 passed, zero skips, source unchanged | `catalogue-backend-final.log` |
| Actual Next proposal, wizard and transfer components | 24 passed | `catalogue-next-components-02.log` |
| Actual Expo proposals, lookup, replay, terms, price and transfer components | 62 passed | `catalogue-native-final.log` |
| Shared proposal transport | 1 passed | `marketplaceCatalogue.test.ts` |
| Next and Expo full TypeScript; shared-core build | Passed | `catalogue-next-types.log`, `catalogue-mobile-types.log` |

These checks overlap existing contract suites and are not a full-candidate acceptance claim. Source integration must additionally connect the new notification recorder after the review save and apply catalogue validation to the new moderator publication path. Final combined evidence and publication mappings belong to the orchestration checkpoint. No production migration, deployment or provider delivery was performed.
