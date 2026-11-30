# Completed client and boundary jobs — intermediate candidate 12237315

These receipts belong to candidate `122373156634b4ba0ec309bf20a4166eef00022a`, tree `8f92730f5f63d37a80501aabf275074606816727`. The six jobs below checked out synthetic PR merge `5d4cc896da3f37e528e4620438426c4d35aab9e6`; its Git tree is identical to the candidate. Its parents are Package B `f3496d2f0acd4ef89edf6661ce0cbeff53a5a982` and this Package C candidate, in that order.

The [Shared Core Consolidation run](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618857) also contains an architecture job that failed because two runtime import locations in the committed ledger were stale. These successful jobs do not make that workflow or the intermediate candidate accepted. A subsequent corrected candidate must obtain its own results.

| Job | Actual successful evidence |
| --- | --- |
| shared-core | 8 boundary-inventory controls; 888 tests in 117 files; typecheck and package build |
| mobile | Ten separately reported test cohorts: 44, 6, 52, 61, 487, 221, 36, 148, 120 and 73 tests. Every cohort reported zero failures, cancellations, skips and todos. Lint, TypeScript and dependency-security steps also passed. The 148-test cohort includes the actual OfflineBanner and login lifecycle tests. |
| web-next | Five separate Node cohorts: 11, 14, 2, 33 and 2 tests, each with zero failures/skips; typecheck and Next build passed. |
| web-vite | Eleven separate Node cohorts: 27, 3, 99, 49, 4, 1, 133, 14, 51, 110 and 110 tests, each with zero failures/skips; TypeScript, visual-state audit, UI-boundary audit and Vite build passed. |
| kiosk | Linux Rust compilation and five tests passed, with zero failed/ignored; the additional binary/doc targets contained zero tests. This is not physical Windows kiosk verification. |
| boundary-audit | Six boundary/no-drift controls passed with zero skips; strict changed-line boundary check and released-migration immutability step passed. |

`review.json` records each job URL, checkout receipt, step conclusion and actual cohort command/summary. Cohorts overlap; their counts must not be added into a claimed number of unique behaviors. Browser screenshot review and seeded E2E results are recorded in the separate browser/full review directories. Successful unit/build jobs do not substitute for the installed native journeys, physical devices, staging, or real providers.
