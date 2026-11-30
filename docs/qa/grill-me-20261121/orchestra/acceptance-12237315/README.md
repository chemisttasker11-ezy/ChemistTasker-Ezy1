# Intermediate candidate 12237315 — final disposition

This directory preserves the actual results for source
`122373156634b4ba0ec309bf20a4166eef00022a`, tree
`8f92730f5f63d37a80501aabf275074606816727`. Its final workflow outcome is
**10 successful, 2 failed, 1 cancelled**. It is superseded by corrected source
`2dda5d155c578cf191db422968598e6308ef23d8`; no pass is transferred to that source.
Some individual reports retain their collection-time status. The terminal table
below and [workflow manifest](WORKFLOWS_FINAL.json) control the final status.

| Workflow | Final result | Evidence |
| --- | --- | --- |
| Shared Core Consolidation | Failed | [46502618857](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618857) |
| Architecture Mainline Native Full QA | Failed | [46502618955](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618955) |
| Full Isolated QA | Cancelled | [46502618910](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618910) |
| Serializer Decomposition Contracts | Passed | [46502618808](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618808) |
| Backend Finalization Contracts | Passed | [46502618816](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618816) |
| Backend Runtime Audit | Passed | [46502618768](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618768) |
| Frontend Static and Mobile Lint | Passed | [46502618963](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618963) |
| Public Repository Security | Passed | [46502618941](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618941) |
| CodeQL | Passed | [46502618782](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618782) |
| AHPRA Provider Runtime | Passed, synthetic provider | [46502618756](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618756) |
| Frontend E2E Manual Verification | Passed | [46502618766](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618766) |
| E2E Runner Smoke | Passed | [46502618794](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618794) |
| Fixed Candidate Recovery Acceptance | Passed, disposable database | [46502619084](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502619084) |

## Actual failures and bounded corrections

1. **Architecture:** the generated runtime ledger retained two old source-line
   numbers after the historical-referee fix. Regeneration changed only those two
   line scalars, with no graph change or new cycle allowance. See the
   [architecture record](architecture-review/review.json).
2. **Backend:** the standalone kiosk-pairing fixture omitted the canonical
   `AlertEvent` table. The real notification transaction rolled back, leaving the
   later `Notification` lookup empty. The fixture correction creates the actual
   alert, preference and device tables, preserves the production notification
   path and adds recipient/output assertions. All fourteen literal standalone
   commands passed locally after correction. Those local results are not a
   passing hosted backend result for this source. See [backend review](backend-review/README.md).
3. **iOS:** the fixed-ID email tap completed and the retained screenshot showed
   the native focus ring and keyboard, while all 123 captured hierarchy nodes
   reported `focused=false`. The strict XCUI-focus assertion stopped the journey
   before credential input; enrollment, Package C and system share were not
   reached. The correction observes the existing native onFocus/onBlur state
   through explicit input IDs and retains the mandatory enrollment assertion.
   See [native review](native-review/REVIEW.md).

The Android job **did pass** on this intermediate source, including the C
business/unchanged-finance marker, invoice/PDF marker and renderer mitigation
marker. The continuous collector retained four true observations even though
the final ring-buffer tail was empty. This is evidence for the actual retention
repair, with a fresh cumulative run still required after the later changes.

Full Isolated QA was superseded at 21:00:27 UTC on 30 November under the
workflow's existing cancel-in-progress rule when the corrected candidate was
published. Completed cohorts had no failures, but PostgreSQL had no terminal
summary, Rust was not reached and `QA_SUITE=PASS` was absent. Its final result is
**cancelled**, not a pass or a newly diagnosed test failure. See the
[partial-run and downstream-local record](full-review/README.md).

## Supporting evidence and limits

- [Publication receipt](PUBLICATION_RECEIPT.json) preserves the original bounded
  correction publication and A+B ancestry.
- [Client and boundary review](client-review/README.md) records successful
  component jobs separately from the failed overall workflow.
- [Security review](security-review/REVIEW.md) retains scanner findings and
  previously documented dispositions without suppressing results.
- [Scanner receipt](scanner-review/independent-review.json) covers one real,
  non-skipped daemon protocol test with source/fixture/image/definition evidence;
  it makes no deployed-service or definition-freshness claim.
- [Browser review](browser-review/REVIEW.md) preserves the existing dark-desktop
  contrast issue rather than treating a golden comparison as complete UI approval.
- [Remaining acceptance](REMAINING_ACCEPTANCE.md) distinguishes unbuilt launch
  engines, owner inputs and physical/staging/provider acceptance.

The current candidate has a separate acceptance directory. This historical
record does not grant main-merge, deployment or final release approval.
