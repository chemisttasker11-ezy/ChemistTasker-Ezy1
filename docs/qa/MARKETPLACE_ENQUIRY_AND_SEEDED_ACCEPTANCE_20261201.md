# Marketplace enquiry correction and seeded browser acceptance

## Source and defect

This continues the M9 gap recorded in
`docs/qa/MILESTONE_EXECUTION_EVIDENCE_INDEX_20261201.md`
(index commits `e04d430d` and `ddf68d2a`).
The existing ordinary marketplace engine, agreement validator, stock rules and
receiving-manager policy are retained.

- Base: `1eb4be5556f590fa3a3365e0c41eccfda9e19157`.
- Caller correction: `d8a60f7cad557a2d77f3e4c8a5d72b3498db9dc0`.
- Fixture/browser source: `7aed7917a96c15b7d0723df8312cf1a3a1ca29c6`.
- Combined source diff SHA-256:
  `cfd8555f1a892b09220bcb93e3281e0882935ffeda5063330ae9c48056927c37`.

Both the Next public item page and Expo enquiry screen still sent
`terms: {intent: 'ENQUIRY'}`. The current backend deliberately rejects unknown
agreement fields. The real Django endpoint returned HTTP 400 for that payload
and created no exchange. When the optional `terms` key is omitted, the existing
endpoint records the canonical listing terms. No validator was relaxed.

The two caller changes only remove that obsolete object. The selected pharmacy,
message, request identifier and Expo eligibility/session/submission guards remain.
Focused controls execute the actual components and assert their complete outgoing
bodies. A previous source-only test that required the obsolete object is updated;
its other authority and recovery assertions are retained.

## Added acceptance paths

`frontend_web/e2e/frontend-marketplace-seeded.spec.mjs` adds three actual
Next-to-Django journeys to the existing disposable Next/Vite stack. They contain
no API interception. Login and positive actions use the real UI; authenticated
backend reads and CSRF-protected replay/refusal requests verify resulting state.

| Journey | Positive observations required | Preserved refusal/control |
| --- | --- | --- |
| Enquiry and acceptance | Buyer sends an enquiry at AUD 125.00; seller changes the listing to AUD 150.00 through its price UI; seller accepts the original AUD 125.00 terms; stock becomes reserved. | Enquiry alone leaves stock available. Acceptance replay preserves its version and snapshot. Accepted buyer cancellation returns `409 INVALID_TRANSITION`; listing actions are unavailable. |
| Withdrawal and relist | Seller withdraws and relists an uncommitted listing; the exact listing becomes public/available again, with its independently checked `PLATFORM` audience and maximum preserved. | Same-key replay does not add a version. A separate accepted AUD 75.00 item exposes no withdrawal/relist buttons; both real endpoint calls return `409 LISTING_COMMITTED` and preserve its stock/version/price. |
| Internal custody | Source owner proposes; the receiving manager approves; source owner dispatches; receiving manager confirms receipt. Final detail and the visible received row remain, with no further actions. | A different pharmacy's manager has an empty inbox and receives 404 for detail/approval. The receiving manager also receives 404 for dispatch. These cannot pass on a CSRF/authentication failure; CSRF setup is checked and those failures have different statuses. |

The ordinary-goods UI retains its existing statement that payment/handover are
arranged between the parties and no goods fee is charged. No payment, refund,
external provider or ethical-marketplace action is introduced.

## Fixture and gate isolation

The new `backend/testing/marketplace_acceptance_fixture.py` requires test mode,
the existing guarded E2E settings, explicit `E2E_SEEDED_MARKETPLACE=1` opt-in,
captured email and the memory broker. It refuses reseeding. It creates dedicated
synthetic actors and ordinary goods through the existing canonical transitions.
The three browser targets remain available, without enquiries or transfers;
a separate historical commitment supplies the stock-refusal control.

Existing owner, worker, candidate and invoice fixtures are unchanged. Marketplace
release switches are enabled only inside the explicitly opted-in E2E settings;
application defaults and ethical gates are unchanged. The launcher forwards the
new flag through Docker and the existing explicit Python fallback.

The seeded configuration retains one worker, zero retries and fresh-server
ownership. Its frozen `testMatch` contains the original seeded spec plus the new
marketplace spec. Root owns later combined registration of the independently
authored availability/preferences cases. The new backend fixture label is added
to the existing Shared Core marketplace cohort and Full QA command. The changed
Next/Expo compiled test files were already registered.

## Verification and preserved failed attempts

| Check | Observed result | Boundary |
| --- | --- | --- |
| Actual-component baseline, before caller edits | 13 tests: 11 passed, two failed, zero skips. Both new enquiry checks found the extra `terms.intent` object. | Real component execution with isolated platform/network boundaries. |
| Initial fixture draft | Five tests ran: one passed, four setup errors. The submit response has no `id`; the fixture incorrectly discarded its earlier creation ID. | Fixture implementation error, not a product failure or successful acceptance. Retained and corrected by preserving the canonical creation ID. |
| Corrected Django fixture/API cohort | Five passed, zero skips; test phase 2.289 seconds, total process 180.773 seconds including fresh migrations. | In-process `APIClient`/`force_authenticate` endpoint controls, not browser login or network transport. Strict old-body 400/no-write, canonical new-body 201, exact terms, guard/reseed, stock refusal and current transfer authority are asserted. |
| Final compiled-client cohort | 20 passed, zero skips; 3.073 seconds. | Next/Expo enquiry bodies, current buying scope, double submission, changed-account/denied eligibility and existing agreement/replay controls. No installed Expo claim. |
| Typechecks | Next `npm run typecheck` and mobile `node node_modules/typescript/bin/tsc --noEmit` exited zero. | The earlier mobile `npm run typecheck` attempt exited one because that package has no script by that name; it is not presented as a successful command. |
| Final Playwright discovery | Five cases in two files: three new M9 cases and two original seeded cases. | Discovery only; no browser execution or pass count is claimed. |
| Static preparation | Changed JavaScript/Python syntax, shell syntax, YAML/focused label registration and `git diff --check` passed. | No replacement for runtime acceptance. |

Focused runtime commands were:

```sh
python backend/manage.py test testing.test_marketplace_acceptance_fixture --settings=core.contract_test_settings --noinput -v2
node --test frontend_web/landing_next/features/marketplace/agreementTerms.test.mjs frontend_mobile/scripts/marketplace-agreement.test.cjs frontend_mobile/scripts/marketplace-parity.test.cjs
```

The first command used the existing isolated Python environment with explicit
synthetic test/provider configuration. The component baseline ran the same two
agreement files before the caller correction; the final command additionally ran
seven existing native parity controls. The increase from 13 to 20 is not seven
additional repaired failures. Runtime source/test bytes are frozen in the
two source commits above. No broad cohort was rerun for this work.

## Independent review and execution still required

The independent frontend/native reviewer checked the complete caller, fixture,
gate and browser changes without rerunning the cohorts. Its corrections are
included: retain the transfer action/detail response distinction, require a
visible final received row, and change the real listing price before asserting
an immutable agreement. Backend validation, exact authority refusals and stock
commitments remain intact.

No usable local browser is available. The installed `/usr/bin/chromium` wrapper
fails with exit 127 because its target binary is missing; pinned Playwright 1.63
Chromium 1243 is also absent. Docker is unavailable here. No browser was downloaded,
substituted or emulated. The existing pinned hosted Docker seeded gate must run
these three journeys on the newly published source and retain its actual report,
traces and attached state proofs. New-source installed native acceptance remains
separate. M9 is not declared fully accepted by this document.

## Retained local evidence identities

Only reviewed results and hashes are committed. Raw logs and the derivation
manifest remain local; no provider values or runtime log contents are included.

| Local evidence | SHA-256 |
| --- | --- |
| `m9-client-before.log` | `4aa88b54ea49b70ec4261eb6136966c63920c95de1dbcdd8c5c0f1c56b5701e6` |
| `m9-client-after.log` | `8d5a0688ea262a59365e07fbc114065b8f299a283e0834791e9f3edd6d723482` |
| `m9-fixture-initial.log` | `1da44816a6041e2c1b2f2e520e544b792b85d472011d249edd847ec49a8a0b06` |
| `m9-fixture-corrected.log` | `4ec77faa4f0e2c2bdf47f31474fee00d29ddaf7f465a927dc4e8894065aed209` |
| `m9-next-typecheck.log` | `c78e414d6b3bacf3ae970477f0bd3177f3f906f60573f4fd779c35edb967978e` |
| `m9-mobile-typecheck.log` (missing script attempt) | `c39d40f8fc1bf19548266d3e48433ebc1b830de59817f75426de4ea7aaa6bf34` |
| `m9-mobile-tsc.log` (successful empty output) | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| `m9-typecheck-command-receipts.json` (exact commands and observed exit statuses) | `70cba526f5c5dc9d0c2037278a9098c1549cdc8605850180c224319bda307af9` |
| `m9-browser-final-discovery.log` | `f3d69daf2521443e70c3dc8d794178f3431b1738e89bfb4f6912799f58891e53` |
| `m9-review-manifest.json` | `ecc0e76bdd76f6e4ea9a839accc30c608093c766730e3e96b23f0850910fffb9` |
