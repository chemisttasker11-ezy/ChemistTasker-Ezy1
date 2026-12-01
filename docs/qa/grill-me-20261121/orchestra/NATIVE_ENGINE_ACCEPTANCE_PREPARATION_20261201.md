# Additive installed acceptance for prepared commercial and leave engines

This harness extends the same source-built Android and iOS application used by
the existing common, Package C, invoice and actual iOS system-share gates. It
does not transfer any earlier native result to a changed candidate. Installed
execution and artifact review remain required after integration.

## Execution boundary

The original common and Package C commands, mandatory login/enrollment
observations, calendar permission checks, account return and financial
fingerprint verifier remain unchanged. Only after that verifier passes does the
workflow seed the new synthetic data, run the additive Maestro flow and verify
its committed server effects. The original invoice/PDF/email journey and actual
iOS system-share XCTest follow unchanged. Android's continuous renderer
collector and failure diagnostics remain active through the added journey.

The workflow-generated `core.native_smoke_settings` explicitly opts into the
fixture. Its guard requires `APP_ENV=test`, that exact settings name, the opt-in,
captured email and a local disposable database. Production defaults and policy
configuration are unchanged. The fixture module can be imported while settings
are loading without importing models or initializing Django.

## What the installed application must do

1. Open the actual manager posting route and load the seeded private full-time
   form through the existing saved-draft UI. Obtain a real server quote and
   display the price, included entitlement and every synthetic term.
2. Observe that saving is disabled before the consent checkbox is selected.
   Explicitly select consent and prepare exactly one unpaid purchase with one
   attempt and one exact request receipt. No checkout is opened.
3. Stop and relaunch the application without clearing data. Discover and reread
   the saved purchase through the actual UI. Verify the retained role, employment
   type, audience and description on their own native text nodes. These labels
   use the separately reviewed presentation mapping; stored payloads stay raw.
4. On the real manager leave screens, distinguish an initialized ten-unit
   account, a certified zero and an account without an opening. Approve the
   ready 7.5-unit request using the current signed server estimate. Observe the
   7.5-unit commitment, 2.5-unit remainder and history. The zero-balance request
   must keep its final approval button disabled and remain pending.

All quantities and commercial terms are explicitly labelled synthetic fixture
data. They are not an approved price, payroll accrual rule, entitlement source,
trial decision, refund decision or launch policy. The dedicated part-time
worker is separate from the existing native manager and does not receive new
administration authority.

## Provider and financial limits

The prepared-purchase service performs invoice-configuration preflight reads.
The fixture returns exactly the synthetic issuer, tax ID and GST-rate facts
already documented in `billing.platform_invoice_test_support`; each read is
recorded as synthetic. Real Stripe HTTP, checkout session create/retrieve/expire,
external DNS, TCP connections and datagrams are rejected and recorded. The local
native backend and, for local contract tests, the local disposable PostgreSQL
port remain usable. The fixture never returns a successful checkout or payment.

The original referee-decline path also deletes a Redis reminder marker. A
combined local control exposed that separate local infrastructure dependency:
the unchanged C verifier passed, but the new fence recorded the attempted Redis
connection and correctly failed the additive verifier. The guarded native
fixture now captures only that reminder Redis factory with a local marker store
that preserves `get`, `set`, `delete`, NX and TTL. The canonical cancellation and
decline services still execute. Unsupported keys or operations fail closed. A
control preloads a marker and requires the real decline to remove it, alongside
the original C financial verifier. This tests the transport contract and does
not certify an actual Redis deployment. The failed local run is retained.

The server verifier requires the exact prepared-only purchase state, retained
snapshot and current manager identity, matching request fingerprint, actual
discovery/detail reads and exactly one successful approval request containing a
balance token. It compares the existing billing, invoice, reward, trial, shift
and assignment fingerprints. Only the three new unpaid purchase receipt tables
may differ; the leave ledger must contain exactly two certified openings and
one signed commitment. An unknown opening cannot become an invented account.

## Reviewable artifacts

The guarded seed materializes only numeric pharmacy/leave IDs into the reviewed
YAML template and records its SHA-256. The job retains:

- `/tmp/native-engine-baseline.json`
- `/tmp/native-engine-acceptance.yaml`
- `/tmp/native-engine-network-attempts.jsonl` if any forbidden operation occurs
- `/tmp/native-engine-invoice-preflight.jsonl`
- `/tmp/native-engine-http.jsonl`
- `/tmp/native-engine-reminder-markers.jsonl` (captured operation facts and key hashes)
- The ordinary Maestro command records, screenshots and native diagnostics.

HTTP receipts contain operation paths, statuses, hashes and whether an approval
token was present. They contain no credentials, tokens, raw request bodies or
provider URLs. Backend positive and tamper controls verify this harness but do
not replace installed-client evidence. Real provider integration, physical
devices, staging and owner-approved activation remain separate acceptance work.

## Central workflow hooks

In the existing generated native settings, set the explicit opt-in and configure
the two purchase and two leave adapters from `testing.native_engine_fixture`.
Set the platform invoice configuration to that module's `INVOICE_CONFIG` and
append `NativeEngineAcceptanceMiddleware` to the native-only middleware list.
After `verify_package_c_native()` succeeds, execute exactly once:

```sh
python backend/manage.py shell -c "from testing.native_engine_fixture import seed_native_engine; seed_native_engine()"
maestro --device "$DEVICE" test /tmp/native-engine-acceptance.yaml
python backend/manage.py shell -c "from testing.native_engine_fixture import verify_native_engine; verify_native_engine()"
```

`$DEVICE` is the existing job's Android serial or iOS simulator UDID. The
standard-library configuration controls require both jobs to preserve this order,
all mandatory observations and existing 30-second assertion limits. No retries,
optional acceptance actions, injected app state or calendar/enrollment bypasses
are introduced.
