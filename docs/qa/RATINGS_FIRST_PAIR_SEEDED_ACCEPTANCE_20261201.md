# First-pair ratings and private-block seeded acceptance

## Source and remaining milestone scope

This continues the M7 browser gap recorded in
`MILESTONE_EXECUTION_EVIDENCE_INDEX_20261201.md`.

- Base: `7fafad88c750849011ebf2e619deecb0c51262eb`.
- Initial source: `c2412d35366ece2a764bdd530e5c52f06c702270`.
- Scoped browser follow-up: `4540eb2dfa4fe70efe44d5eea1e9facce1537f3f`.
- Final source tree: `f7af1adf4c29ef9b4648785ba5ec8cb93d40fe7d`.
- Combined source diff SHA-256:
  `56dd0c202760141d5f1d4d13ea912aa79c03ddf5bd9a01af001673bf65410d90`.

The change adds a dedicated synthetic fixture, five fixture/endpoint controls,
one real-backend browser case and additive runner/CI registration. Application
rating eligibility, private-block policy, public reliability rules and client
components are unchanged. There is no new penalty, provider call or booking
payment action.

## Explicit fixture prerequisites

`backend/testing/ratings_acceptance_fixture.py` requires test mode, the guarded
disposable E2E settings, the separate `E2E_SEEDED_RATINGS=1` opt-in, captured email
and the memory broker. Creation is atomic and an existing synthetic actor causes
reseed refusal before any replacement data is written.

The fixture creates a dedicated owner, external pharmacist, unrelated pharmacy
manager and two pharmacies. The external worker has no staff membership or
management authority. The unrelated manager has current authority at the second
pharmacy and none at the rated pharmacy. Existing owner/worker, invoice,
candidate, marketplace and preference fixtures are unchanged.

One completed accepted booking is prepared with a matching accepted offer,
assignment and frozen `PLATFORM` / `PUBLIC` provenance, its original occurrence
and AUD 80.00 rate. This historical booking is an explicit prerequisite; its
acceptance and payment were not executed by this case. A separate future public
posting supplies a visible opportunity. Synthetic proprietor verification facts
permit that posting without a provider request or policy override.

The target first-pair ratings, repeat answers and private preferences start
absent. Unknown frozen provenance remains ineligible; a focused negative control
removes that evidence only in its disposable test and requires both rating
directions to return 403 without creating a rating.

## Browser actions required on the published continuation

`frontend_web/e2e/frontend-ratings-seeded.spec.mjs` uses separate real browser
contexts and Next login, then follows the authenticated redirect into Vite.
It contains no response interception or direct database mutation.

1. The owner opens the actual history date and submits four stars plus the exact
   comment through its rating dialog. The worker submits five stars and its
   exact comment through the pharmacy-rating dialog. Actual response targets,
   request bodies and stored received-rating rows must agree.
2. Exact-body replay must retain each original rating. Both first-pair prompts
   become complete; reopening the owner dialog shows its complete state and a
   disabled save action. This is not a later repeat-work submission.
3. The owner opens the actual historical worker profile. Its response must retain
   the worker identity and omit email, phone and resume. Cancelling the private
   block confirmation must send zero PUT requests and keep the setting false.
4. Confirming the block must send exactly the scoped `{blocked: true}` request.
   The worker and unrelated authenticated manager must each receive 404, without
   a `blocked` field, for both private reads and writes. CSRF setup and successful
   authenticated identity reads distinguish these from authentication failures.
5. The worker uses the existing search filter for this pharmacy. Its exact
   real search response and rendered empty state must hide the opportunity;
   unrelated seeded pharmacies need not disappear. Existing history, both stored ratings and worker notification
   IDs remain. The history UI still exposes its existing rating action and no
   private pharmacy setting.
6. Confirming unblock sends exactly `{blocked: false}` and restores the same
   future opportunity in the real response and rendered board. The final JSON
   attachment identifies the prepared-booking prerequisite and observed results.

## Local verification

| Check | Observed result | Evidence boundary |
| --- | --- | --- |
| Focused Django controls | Five passed, zero failures/errors/skips; 0.984 seconds test phase and 186.847 seconds including fresh migrations. | In-process `APIClient` / `force_authenticate` exercises actual permissions and persistence. It does not establish browser login, network transport or installed-app behavior. |
| Frozen source identity | Both fixture/test hashes match the bytes captured before the passing command. | The passing run is bound to the source above without rerunning a broad cohort. |
| Final Playwright discovery | One case in one file, exit zero. | Discovery only; no browser was launched. |
| Static preparation | Python/JavaScript syntax, shell syntax, YAML/label inspection and `git diff --check` passed. | These checks establish preparation, not browser acceptance. |
| Independent review | A separate reviewer inspected all nine source paths and traced the actual history/rating/private-control contracts. Its requested real pharmacy search bounds the empty-state assertion to this fixture. | No duplicate test execution was performed. |

The five backend controls cover guard/reseed and untouched targets, external
scope and eligible history, fail-closed missing provenance, both exact rating
directions with replay/complete prompts, and block privacy/future-feed filtering
while retaining ratings, accepted work and notification/email counts.
The retained log includes existing CSS and unordered-pagination warnings and the
expected 403/404 responses from negative controls. The first execution passed;
its local filename retains the `initial` suffix.

The focused command was:

```sh
python backend/manage.py test testing.test_ratings_acceptance_fixture --settings=core.contract_test_settings --noinput -v2
```

It used the existing isolated Python environment and explicit synthetic test
configuration. The new label is included in the existing Shared Core
Kernel/domain cohort and Full QA ratings cohort, avoiding an additional
migration-only CI process. The separate ratings opt-in is forwarded through
the existing local and Docker seeded paths and retains the marketplace opt-in.
Root owns the final combined seeded `testMatch` registration; it must include
`frontend-ratings-seeded.spec.mjs` before the new hosted execution.

## Execution still required and retained identities

The pinned Playwright 1.63 Chromium 1243 executable is unavailable locally and
the system Chromium wrapper has no target binary. No alternate browser,
download bypass or synthetic browser result was used. The new published source
must execute this case in the existing pinned seeded browser gate and retain
its real report and artifacts. This document does not close installed native,
physical accessibility, later repeat-work or wider public-reliability acceptance.

Raw logs and derivation receipts remain local. Only reviewed summaries and
identities are committed.

| Local evidence | SHA-256 |
| --- | --- |
| `m7-ratings-fixture-initial.log` | `2a3abcf56d8671306b7bf8a7823f55ce3aed9061cf4ffb9cb08b0654e10120a2` |
| `m7-ratings-fixture-initial.json` | `2baf976c85c8ad5b40e8c2943ba75f26657f6ab2a9cd1edca05f31f57c25e99b` |
| `m7-ratings-browser-scoped-discovery.log` | `72d396bbb446de3681f3ce22c87069ea3b33b03a4f97a57b4e4556cb25deed4a` |
| `ratings-browser-independent-review-draft-hashes.json` | `df62385348423db2673e757af7bb0ccae546c89b07fa02c9c37cca55df0329c5` |
| `m7-ratings-scoped-source-manifest.json` | `4286ed4836211d72e2e1abfcf58e019c815b506629f018256fb8dea0de4ca627` |
