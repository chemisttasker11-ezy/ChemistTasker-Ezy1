# M8 remaining-work reconstruction — bounded engineering review

## Provenance and scope

The original interrupted Package C worktree and its dirty M8 source were unavailable. This change is a reconstruction from `PACKAGE_C_WORKSPACE_RECOVERY_20261130.md` and `PACKAGE_C_OWNER_ANSWER_RECONCILIATION_20261130.md`; it is not a recovery of the original unpublished Git objects or a reuse of their earlier test evidence.

The reconstruction starts at Package C `974c4dbaeba670f857674a702d6ee36d7ff0692d` plus the accepted-break correction. The independently tested accepted-break commit is `9c3b46d7d63f79e50350a6c405a1507a7e3ad875`; its equivalent local parent here is `e5c3d73bdf755b3ccb895d2ded046c4bc7e66231`. Integrate the accepted-break change once, then this remaining-work change.

The final backend delta against that parent, captured before testing and verified unchanged afterward, has SHA-256 `79dc4a6a5fb14736e640999c70d8ddc1701a5f9aa8fd125018f331b6da96b960` (`git diff HEAD --binary -- backend` before commit). Documentation is outside this source digest.

## Resulting contract

The current pharmacy manager can explicitly prepare one future remaining-work minute and unpaid-break duration after the original work has started and the booked worker's release has been approved. A no-show requires its existing separate attested operational release. Preparing a window does not decide a no-show, impose a worker monetary penalty, automatically approve a cancellation, publish work, or request a provider transaction.

`prepare_remaining` accepts `request_key`, an offset-bearing `remaining_start_at`, integer `remaining_unpaid_break_minutes`, and `attested: true`. Exact retries preserve the original body and UUID even after the selected start passes. Changed retries and competing preparation keys cannot create another window.

`remaining_work` describes the original accepted window and any restriction. `replacement_occurrences` contains the protected new occurrence, its original assignment ID, new slot ID, request UUID, pharmacy-local date/instants/timezone and unpaid break. Web/native recovery can therefore reconcile a positive matching receipt; an empty read cannot establish that an interrupted POST failed.

The new slot preserves the original agreed end and rate. It remains unpublished until the existing explicit repost action validates current publication authority and audience. The original assignment and accepted terms remain retained history. The mapping uses protected relationships, application immutability and a PostgreSQL update/delete trigger; clearing its nullable actor for anonymization retains the original actor ID and immutable terms.

## Money, matching and reviewer findings

Only the existing one-use benefit for an unambiguously paid, wholly cancelled checkout can fund an eligible remaining window. Refund submission/reversal, changed original or replacement terms, larger unpaid deductions, partial bundles, unsupported no-show money and uncertain allocations do not manufacture a new free credit or refund amount. Multidate preparation and ambiguous daylight-saving windows require review. Existing returned-Pills and explicit no-show operational flows remain separate.

Provider refunds acquire the live Shift before Payment and then the cancellation case. Refund retry also uses Payment before Case when the historical Shift link is absent. Initial historical remedy selection and support decisions do not acquire a Payment lock. The tests hold real database row locks to verify these claims. Actual cumulative refund facts are recorded in permanent action history. A provider reversal preserves confirmed replacement assignments and moves conflicting money to review.

Automatic fee retention requires completed confirmed work and use of the original benefit. Review reproduced and corrected a further allocation error: a credited replacement could cancel, then a different booking on the same mapped slot incorrectly justify retention of the original fee. Multiple assignment histories now remain in review because the existing credit's `used_at` does not establish allocation to the later booking.

Referral waiver requires actual confirmed work covering the new window; an application or accepted-but-unconfirmed offer is insufficient. Matching notification identity includes the immutable prepared window and authorization rechecks that exact occurrence, current availability and opt-in. A reproduced timezone regression had suppressed still-future Brisbane work after Sydney's date changed. The matcher now relies on the canonical pharmacy-zone future-occurrence filter instead of applying a second app-zone date cutoff.

## Fresh verification

All provider objects, users, pharmacies, database rows and external delivery boundaries in these tests are synthetic. No real charge, refund, message or production migration was performed.

| Evidence | Result |
|---|---|
| Final unchanged-source PostgreSQL 16.14 cohort, `fsync=on` | **288 passed, zero failed, zero skipped**, 158.238 seconds |
| New mapping migration 0006 | Forward application, reverse/reapply preserving original case/actions/accepted work, trigger recreation and direct-SQL immutability passed in that cohort |
| Parallel manager preparation | Exactly one protected window under distinct concurrent requests |
| Credit confirmation versus provider reversal | Serialized outcome, no duplicate benefit, confirmed replacement preserved |
| Historical initial remedy/retry versus Payment lock | Initial selection does not wait on Payment; retry waits before locking Case |
| Actual accepted replacement, referral, notification and client HTTP contracts | Passed in the final cohort |
| Existing cancellation, worker approval, agreements, refund notices, posted booking, checkout reservation and fulfillment fee controls | Passed in the final cohort |
| Five mandatory holiday/rate modules | Included in the same 288-test cohort; counts must not be added |
| Offline holiday reconciliation | Eight state/territory calendars, 56 local regions and ten part-day records checked; existing unconfirmed 2027 declarations retained |
| Migration state drift | `makemigrations --check --dry-run` reports no changes |
| Whitespace/diff check | Passed |

The final Django labels were:

```text
shifts.test_cancellation_replacements shifts.test_cancellation_accepted_breaks
shifts.test_booking_cancellation shifts.test_booking_cancellation_postgres
shifts.test_worker_cancellation_approval shifts.test_agreements
shifts.test_cancellation_referrals shifts.test_opportunity_delivery
shifts.test_post_lifecycle_producers billing.test_cancellation_finance
billing.test_money_alerts billing.test_posted_booking_policy
billing.test_fulfillment_confirmation billing.test_checkout_reservations_postgres
billing.test_fulfillment_fee_postgres shifts.test_pr201_b14
shifts.test_pr201_holidays shifts.test_pr201_award_floor
shifts.test_pr201_employee_work_base shifts.test_pricing_contract
```

The isolated runner used `--settings=core.postgres_test_settings --noinput --keepdb --verbosity=2`. PostgreSQL started, tested and stopped in the same executor process namespace. Earlier cross-namespace service failures are infrastructure evidence, not domain failures or successful database tests.

Final local evidence retained under `/workspace/scratch/fb45103ef109/`:

| File | SHA-256 |
|---|---|
| `m08-remaining-final-pg.log` | `661b6565c91230f5afe45f9369aab30799a3378efc25296a5e18ae63d9a80505` |
| `m08-remaining-holiday-reconcile.log` | `8b4701ece7ef862bca764ebb2004fd7033f55f9a81738163e2ea376917fe85ae` |
| `m08-remaining-schema.log` | `d5a2738da9681b4c0bc8ab96f1818d70ea4f8ce69ac41db478e9509a5e845e5f` |
| `m08-remaining-matching-before.log` | `bc25e5e35224dcdfe5bd4caecce062229f4b82aad1ae20600db5080f89ecf1bb` |
| `m08-remaining-chain-before.log` | `764dadec47b19f0edfffc9dec3383cdcb6e64b158b596a8f66fd7d0286b1f021` |

The earlier 104-test implementation run and 135-test refinement run are separate overlapping checkpoints. The latter exposed two synthetic corruption fixtures attempting normal writes that retained-assignment protection correctly refused. Those fixtures were corrected to explicitly represent out-of-band corruption; the complete final 288-test result supersedes those checkpoints. The matching and replacement-chain negative controls failed for the stated behavior before their corrections and passed afterward.

## Integration boundary

This closes the bounded backend reconstruction and its Light review controls. The root integration owner must preserve the accepted-break ancestry, reconcile migration 0006 with other recovered lanes, regenerate the cumulative runtime dependency ledger and run the final assembled client/native and Full Senior Package Testing gates. This note does not claim Package C acceptance, current iOS acceptance, staging rehearsal, provider readiness, owner approval of unresolved allocation policies or production release.
