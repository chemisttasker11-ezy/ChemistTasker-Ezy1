# Standalone leave: certified engine increment — 1 December 2026

This increment implements the owner's approved standalone leave policy in the prepared workforce ledger. It does not activate a production deployment. The authority/opening work is in `2330f8ac` and `84f1b14b`; this increment adds dated employment certification, exact ordinary-time accrual, chronological projected funding, source cutovers, signed annual advances and taken-leave settlement. Web/Expo administration and the scheduled accrual runner follow as separately reviewable increments. It is not a claim that the whole owner scope is complete.

## Authority and legal scope

Payroll configuration and provider credentials are not prerequisites. Every write follows the existing foundation → sorted current users → membership → pharmacy policy gate → account locks and rechecks the current owner or explicit per-operation designation. Scope requires a certified national-system employment relationship, applicable instrument and retained applicability evidence; pharmacy geography does not establish federal employment-law coverage. State-system employment is explicitly unsupported by this catalog and is not assigned guessed federal entitlements.

Primary sources checked on 1 December 2026:

| Source | Effective version / clauses | Implemented boundary |
| --- | --- | --- |
| [Fair Work Act 2009](https://www.legislation.gov.au/C2009A00028/latest/text) | Compilation 73, 7 July 2026; sections 13–14, 22, 86–89, 95–98 | Explicit national-system applicability; eligible service; permanent employee annual and shared personal/carer accrual; ordinary hours; public-holiday exclusions. |
| [Current Act text](https://www.legislation.gov.au/C2009A00028/2026-07-07/2026-07-07/text/original/epub/OEBPS/document_1/document_1.html) | Section 22(2) | Unpaid/unauthorized absence excluded, with explicit qualifying community-service and statutory/agreed stand-down evidence. |
| [FWO annual leave](https://www.fairwork.gov.au/leave/annual-leave) | Reviewed 1 December 2026 | Progressive accrual during eligible ordinary service, including paid leave; ordinary unpaid absence does not accrue. Four weeks, or five for the applicable qualifying shiftworker. |
| [FWO paid sick and carer's leave](https://www.fairwork.gov.au/leave/sick-and-carers-leave/paid-sick-and-carers-leave) | Reviewed 1 December 2026 | Shared personal/carer bank; one twenty-sixth of annual ordinary hours, independent of the distribution of working days. |
| [Pharmacy Industry Award MA000012](https://awards.fairwork.gov.au/MA000012.html) | Incorporates amendments through 1 December 2026, PR813656; clauses 9, 10.4–10.5, 23.2 and 23.4 | Written part-time ordinary pattern; verified full-time 38-hour average; narrow qualifying shiftworker definition; specific retained written annual advance with both signatures and guardian signature when under 18. |
| [FWO compassionate leave](https://www.fairwork.gov.au/leave/compassionate-and-bereavement-leave) | Reviewed 1 December 2026 | Protected occasion-based workflow remains outside ordinary annual/personal account gating. |
| [FWO family and domestic violence leave](https://www.fairwork.gov.au/leave/family-and-domestic-violence-leave) | Reviewed 1 December 2026 | Does not invent a prorated or accumulating ordinary leave bank. Existing protected workflow is preserved; an OTHER/STUDY service period requires explicit accrual-treatment evidence. |

The annual `weeks / 52` and personal `2 / 52 = 1 / 26` calculations are implementation derivations from these entitlements, not quoted statutory formulas. Higher verified terms are effective-dated and require their retained source. No source in this catalog creates a long-service or FDV balance engine.

## Calculation and source integrity

An owner/designated administrator certifies a complete dated ordinary-hours cycle. Part-time hours come from the canonical accepted written engagement pattern, including unpaid meal gaps; a second conflicting pattern is refused. Full-time Pharmacy Award certification must describe the actual complete 38-hour average cycle, and no default cycle is supplied by the server. Unsupported daylight-saving transitions, unknown holiday-calendar scope, ambiguous engagements, missing coverage and missing service evidence produce explicit review-required errors.

Accrual uses exact rational ordinary hours and entitlement factors. Each immutable credit records the source period, certification/service revisions, exact entitlement, six-place half-even amount and residual before/after. Partitioning a period preserves the same cumulative exact entitlement. The next period starts at the retained cursor; a gap after a correction cannot silently skip service. The generic prepared accrual API cannot inject arbitrary hours into these national catalog accounts.

Opening balances remain explicitly dated, previewed and certified. Missing remains uninitialized. Source selection is separate and mandatory: STANDALONE computes only service after the certified cutover; EXTERNAL disables standalone credits and future accrual projection. An externally certified target creates a dated delta adjustment, not an overwrite or a second opening. Completed commitments must be reconciled as taken before a provider statement that includes them is adopted. Source revisions and residual/cutover evidence remain append-only under the same account lock.

Approval reuses the canonical leave decision and existing staffing/pay-treatment history. The signed estimate binds the exact request, employment/work evidence, policy, account revision, source revision, chronological obligations and projected service. Later accrual cannot fund an earlier obligation. Competing future approvals serialize, and a source switch while an approval waits invalidates its estimate. Changing future certification or service evidence also revalidates every initialized national account in that transaction; any unfunded prior promise rolls the change back. Moving or voiding a service source checks its previous interval as well as the new interval against already frozen credits.

A specific written Pharmacy Award annual advance can authorize only its bound request and amount. Later earned entitlement repays its allowed debt; a correction cannot reuse an already repaid advance, including when the correction and accrual share a timestamp. Completed leave converts COMMITMENT to one linked release plus TAKEN with no double deduction. Generic reversal of an approved or taken national-account leave fact is refused until a coherent canonical withdrawal/correction workflow exists.

## Verification and remaining work

The focused PostgreSQL 16.14 cohort passed **54/54 tests, zero skips**, in 50.684 seconds (log `leave-engine-pg.log`, isolated development database, fsync on). It covers certified ordinary hours, shared personal/carer requests, public holidays and meal gaps, exact cumulative rounding, higher dated terms, source cutover and replay, unknown scope/openings, written advances, taken settlement, corrections, retrospective source changes, stale employment applicability, retained pay classification and three real concurrent-connection cases. The standalone HTTP controls include cross-role refusal, strict fields and own-account history. The separate authority cohort already covers grant revocation and bounded CSV export.

The next increments must complete the user-facing web/Expo setup and administration, bounded scheduled accrual with recorded review-required failures, and current funding-review visibility when protected/unpaid leave changes a projection. Ordinary paid leave cannot fall back to missing/unknown employment evidence. Protected and qualifying unpaid approval is not denied merely because an ordinary balance is absent. Existing historical approvals retain their original recorded status/classification and do not acquire fabricated historical balance facts.

No native installed GPS result is asserted by this report. Native run 46577949334 is monitored separately against its exact published source; mocked-location refusal can provide negative evidence only.
