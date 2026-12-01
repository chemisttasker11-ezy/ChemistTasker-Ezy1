# Finance serializer public error contract

## Scope and source

Reviewed source: `220fc7e7781fc85f6c6d8012d69b48c428b8d9eb`, based directly on
published `edb52d657308e2d64079cd9d819fa513f4a5bfe2`.

Four existing `CalculationError` adapters in `worker_finance/serializers.py`
now use `exc.public_detail` and suppress diagnostic exception chaining with
`from None`, matching the existing service adapters. These are customer ABN,
invoice customer-snapshot ABN, issuer ABN and expense-input validation.
Their current calculator callees raise authored `_InputCalculationError`
messages. This is defensive contract consistency; the injected diagnostic
control is not evidence of an existing external exploit.

The production diff is four line replacements. It changes no calculations,
authorization, serializer fields, validation ordering, response envelopes,
database schema or persistence rules. Independent source review found no
blocker. All eight previously existing test methods are AST-identical; six
additional methods exercise the public HTTP API.

## Focused verification

```sh
python backend/manage.py test worker_finance.test_error_privacy \
  --settings=core.contract_test_settings --noinput --verbosity 2
```

The disposable SQLite contract environment used explicit `APP_ENV=test` and
`DEBUG=true`, synthetic provider settings and no live provider calls.

| Control | Observed result |
| --- | --- |
| Original published serializers with the new unchanged tests | 14 tests; exactly eight expected fault-injection subtest failures across the four adapters; zero errors. Authored validation controls passed. |
| Immutable corrected source above | 14 tests passed, zero failures, errors or skips; test body 0.317 seconds. Fresh migration setup is outside that duration. |
| Customer create/update diagnostic | Generic public response; diagnostic absent from response and captured logs; saved customer and ABN registry metadata unchanged. |
| Invoice snapshot and issuer diagnostics | Preview and save refuse with the expected field envelope; no invoice or revision is created, and snapshot validation leaves the saved customer unchanged. |
| Expense create/update diagnostic | Generic public validation response; diagnostic absent from response and captured logs; no extra expense and no changed amounts or version. |
| Real authored validation | ABN length/checksum messages remain specific across all three ABN adapters; GST tax-code and one-eleventh credit limits remain specific. |

The test file was byte-identical between the pre-fix and post-fix runs. The
post-fix checkout was clean before and after execution. The existing CI
membership/engagement/invoice command already includes this test module.
No broad suite was repeated for these four error translations.

## Retained evidence hashes

Raw logs remain local; only their hashes are recorded here.

| Evidence | SHA-256 |
| --- | --- |
| Pre-fix log | `f5cc83d115737592d20a0281c361bc1cc1c53d8a82550146f4cc3622b915d180` |
| Post-fix log | `a2fae3037c9f3554ba198ca8dbe56ace92dbf8fc087c5c8b81ec4afddf4bacff` |
| Corrected serializers | `525f81e9cc1c1cc7c009bdcf8a84202d866bd6a63fad65a5f533699c516a2940` |
| Test module in both runs | `c95fc0fd3afd521e8d651f4dbc6b092427fa088259125fc9f0c10e29c25e0ea9` |

This evidence belongs to the stated source. Hosted results on the earlier
published commit do not execute the additional controls or accept this change.
