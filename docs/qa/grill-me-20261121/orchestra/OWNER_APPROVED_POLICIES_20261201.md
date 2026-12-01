# Owner-approved implementation policy — 1 December 2026

**All six decisions are APPROVED. Implementation and acceptance remain separate.** The owner supplied the complete “Final Owner-Approved Implementation” instruction in this conversation and explicitly directed parallel implementation while current gates run. This record supersedes only corresponding unresolved proposals; unrelated owner decisions remain unchanged.

Source attachment SHA-256: `8ee32ee6bad62e3be834538ffe47f09f9472cf8872808da86809690e81060089`. User-facing date: 1 December 2026, Australia/Brisbane. Current verified continuation source: `8e85ed216a0fd9d12c5360d837b4326b2dda1af2`, tree `1d4507e97513a6d8e3c18b3b677b5d0b00a4798d`, draft PR #281. Historical green checkpoints are retained as historical evidence, not substituted for current results.

## Binding policies and traceability

### OP-20261201-01 — Proprietor verification

Before public pharmacist advertising only: current proprietor nomination, approved SMS mobile verification and AHPRA where applicable; self-nomination supported. Setup, private drafts, internal rosters and unrelated management remain available. Recheck current authority and pending, rejected, revoked or expired evidence at every canonical publication/escalation path.

Original trace: GM-03-Q07; D18; M3. **Policy: APPROVED. Implementation: IN_PROGRESS. Acceptance: EVIDENCE_OPEN.**

### OP-20261201-02 — Optional regional audience

An authorized organization administrator may enable regional escalation; it is disabled unless explicitly configured. Insert the assigned eligible region between owner group and wider organization, using existing organization/pharmacy relationships, cumulative earlier access, timing and recipient deduplication. Preserve organization-broadcast restrictions and anonymous/paid-reveal privacy.

Original trace: GM-04-Q02, GM-04-Q07, GM-04-Q10; D17 / E01 / E03; M5. **Policy: APPROVED. Implementation: IN_PROGRESS. Acceptance: EVIDENCE_OPEN.**

### OP-20261201-03 — Locum pharmacist commercial minimum

Fixed platform minimum AUD 50/hour for locum pharmacists, including applicable ABN and TFN arrangements. It is not organization-configurable and does not apply indiscriminately to interns, assistants, technicians, students or permanent employees. Higher applicable legal/employment entitlements remain binding. Preserve approved rate modes, exact monetary arithmetic, GST/super composition and existing confirmed terms.

Original trace: GM-10-Q02, GM-10-Q03; D15; M1 / M6. **Policy: APPROVED. Implementation: IN_PROGRESS. Acceptance: EVIDENCE_OPEN.**

### OP-20261201-04 — Subscriber booked-day schedule

Standard gross AUD fee per worker/post:30 for one booked day,50 for two, then20 per additional day. Subscribers pay exactly half:15,25,then10. Aggregate eligible dates across split offers and charge only the appropriate increment; preserve frozen historical facts, paid-period/grace, two-month/ten-total-day trial and existing internal/own-staff/refund/replacement treatment.

Original trace: GM16-Q01, GM16-Q09; D14; M6. **Policy: APPROVED. Implementation: IN_PROGRESS. Acceptance: EVIDENCE_OPEN.**

### OP-20261201-05 — FT/PT recruitment purchase

Gross AUD80 standard or40 subscriber upfront per advertised vacancy;30 days from first successful publication. No additional successful-hire platform fee. Charge each additional vacancy individually. Permitted edits, withdrawal and reopening are free only within the original validity; none resets expiry or adds entitlement. No automatic refund merely for no suitable candidate. Recover failed publication after payment, or reconcile an authorized appropriate refund if recovery cannot resolve it. Locum trial does not automatically apply. Internal recruitment without external advertising is free.

Original trace: GM16-Q06; Row115; M6 / M12. **Policy: APPROVED. Implementation: IN_PROGRESS. Acceptance: EVIDENCE_OPEN.**

### OP-20261201-06 — Standalone leave balances and accrual

Standalone operational leave accounts and append-only ledger from launch, with payroll entirely optional. Authorized owner/designated leave administrator certifies manual/bulk openings and dates; uninitialized is not zero. Use applicable NES/Awards/agreements and verified employment terms with effective dates, authoritative ordinary hours and eligible future accrual. Track commitments, taken leave, available/projected balances, carry-over and auditable corrections. Protect statutory/unpaid/advance exceptions; no unrestricted balance override. External reconciliation must not overwrite history or double-accrue.

Original trace: GM-06-Q05, GM-06-Q03, GM-06-Q04, GM-06-Q06; D26 launch deferral superseded; M10 / M11. **Policy: APPROVED. Implementation: IN_PROGRESS. Acceptance: EVIDENCE_OPEN.**

## Required implementation boundaries

Use the existing canonical verification, audience, rate, purchase, payment, employment and leave domains. The GPS attendance and permanent profile QR work already published on this candidate remains in place. New policy work does not replace their canonical records or existing Manage Pharmacy paths.

FT/PT payment and publication remain independent facts. Use server-generated quotes, immutable purchase/attempt identities, persisted provider idempotency, signed exact amount/currency binding, private pre-payment drafts, one publication entitlement and controlled recovery. A browser return is not payment proof and a posting purchase does not book a worker. Real production collection remains disabled until separate deployment authorization.

Leave is usable with ChemistTasker payroll disabled, an external payroll system, or an optional future connection. Actual opening amounts are later onboarding inputs, not an engineering blocker. Use synthetic data for development and real PostgreSQL for concurrency. Legal source scope and effective dates must be recorded; a pharmacy address alone does not establish the applicable employment system.

## Recorded implementation interpretations

- Advertisement validity begins at first successful publication and is never restarted by an ordinary edit, withdrawal or reopening; this interpretation is expressly instructed by the owner.
- A later locum booking uses the then-valid subscriber tier for its marginal additional days without recalculating earlier invoices. Prior covered dates and immutable quote evidence must prevent split-offer or completed-work fee resets. Existing ambiguous partial-refund allocation rules are not silently replaced.
- A policy decision is not production acceptance. No main merge, deployment, app-store release or real charge/refund is authorized by this record.

## Active engineering lanes

| Lane | Ownership | Current state |
| --- | --- | --- |
| A | Current proprietor publication gate and optional regional escalation; existing identity/audience services | Implementing; native platform CI monitoring continues |
| B | Fixed locum floor, subscriber incremental day pricing, common fulfillment integration | Implementing after precise Shared Core/isolated-fixture CI corrections |
| C | Approved FT/PT purchase policy, expiry/vacancy entitlement, no later hire fee, publication/refund recovery and web/Expo | Extending the prepared canonical engine |
| D | Standalone leave authority, openings/imports, ordinary-hours evidence, projection/commitments, reconciliation and web/Expo | Extending the prepared ledger; current legal sources under review |
| Integration | Authoritative traceability, independent reviews, migrations, PostgreSQL, architecture and actual current-source gates | Active; final Full Senior Package begins after integration |

## Completion standard

Each policy needs working backend and appropriate web/Expo flows, migrations/constraints where required, current authority/privacy controls, positive/negative and boundary coverage, meaningful retry/concurrency evidence, independent review, original-answer traceability and published source/evidence. Schema, isolated unit tests and old green runs are insufficient. After the integrated implementation is complete, run the Full Senior Package on its exact candidate and retain failures/skips with their actual dispositions. Physical devices, real test-mode provider evidence and production authorization remain distinct from synthetic verification.
