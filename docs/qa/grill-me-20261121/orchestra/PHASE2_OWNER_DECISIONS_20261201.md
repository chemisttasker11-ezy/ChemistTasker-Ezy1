> **1 December 2026 continuation:** The owner has authorized completing cumulative A+B+C. All six policy decisions are approved in [OWNER_APPROVED_POLICIES_20261201.md](OWNER_APPROVED_POLICIES_20261201.md). Earlier HOLD, unresolved-decision and environment statements below are historical. The active recovery and acceptance record is [RECOVERY_COMPLETION_20261201.md](RECOVERY_COMPLETION_20261201.md). Implementation, current-source acceptance and production authorization remain separate.

# Phase 2 — six owner decisions

Prepared 1 December 2026 for the discussion after the targeted Phase 1 work.

**The six decisions are unchanged. The FT/PT posting-purchase and leave-balance engines are now built as configurable, tested implementations. Their missing commercial and authoritative policy inputs remain undecided.** This document prepares those decisions; it does not approve a value, enable a production policy, or authorize a release.

The source is the [original owner decision card at `c7496a78069b5ca3936d6774b1cc1f1d6a1abb6c`](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/blob/c7496a78069b5ca3936d6774b1cc1f1d6a1abb6c/docs/qa/grill-me-20261121/orchestra/acceptance-f3496d2f/OWNER_DECISION_CARD_F3496D2F.md), together with the owner's 1 December instruction to retain all six decisions for Phase 2. The historical card remains unchanged. Its statement that the two engines were unbuilt describes that earlier checkpoint and is superseded by the implementation now in the candidate.

## What is ready, and what still needs a decision

The posting-purchase implementation retains the posting and price/terms snapshot, records exact request retries, handles payment attempts and reconciliation, and gates publication through canonical operations. It requires explicit server-side price/terms and operation policies. Production collection is disabled by default, with no fallback that turns an existing accepted-offer fee into an upfront price. The current operation adapter deliberately refuses unsupported fee-credit or replacement modes; choosing such a mode still requires its allocation and lifecycle rules to be implemented and verified. See the [posting policy boundary](../../../../backend/billing/posting_purchase_policy.py), [purchase operations](../../../../backend/billing/posting_purchase_operations.py), and [production settings](../../../../backend/core/settings.py).

The leave-balance implementation has versioned entitlement policies, certified opening imports, accrual, adjustments and reversals, balance/history views, and balance enforcement inside canonical leave approval. Missing certified openings remain unknown rather than becoming zero. Its current calculation path supports balances posted as of approval; a future-projection choice requires the selected authoritative calculation source and an additional adapter. No production entitlement rate or payroll authority is inferred from a synthetic test. See [leave engine preparation](LEAVE_BALANCE_ENGINE_PREPARATION_20261201.md), [leave policy and authority](../../../../backend/workforce/leave_balance_policy.py), and [opening imports](../../../../backend/workforce/leave_balance_imports.py).

| Decision | Already established | Owner input still needed |
| --- | --- | --- |
| 1. Proprietor gate | Nomination and verification are distinct states; D18 remains unconfirmed | Where the gate applies, what completes it, required contacts and self-nomination |
| 2. Regional audience | One owner chain, at most one organization, and custom region administration are confirmed | Whether a region is also an escalation audience, and the associated scope, order, timing and notices |
| 3. Locum minimum | FT/PT scope and supported rate modes remain agreed | Accept or replace the proposed higher-of-$50/hour-and-Award rule, and define its scope |
| 4. Subscriber locum fees | The standard day/worker/post schedule is confirmed | Retain the current subscriber offer unit or define the subscriber schedule/discount and treatment of multiple offers |
| 5. FT/PT upfront purchase | Payment ahead is an approved direction; the engine is built | Price/unit, relation to later fees, publication gate, lifecycle outcomes and subscriber/trial treatment |
| 6. Launch leave balances | Accrual, display and enforcement from launch remain the approved direction; the engine is built | Authoritative entitlement source, certification/correction authority, and ordinary-hours/projection rules |

The confirmed directions and unresolved choices in this table come from the original card. “Built” describes implementation and synthetic verification. It does not imply that every possible policy choice is implemented or that live provider, deployment or final cumulative acceptance has been completed.

## 1. Proprietor nomination and verification gate

**Decision to record: at what point must a pharmacy supply proprietor information, and what must be complete before it can proceed?**

The retained choices are to keep nomination optional, require it at pharmacy creation, or require it before public pharmacist-shift posting. Requiring a nomination and requiring completed verification have different effects. A named proprietor whose verification is pending should not accidentally satisfy a rule that requires successful SMS/AHPRA verification. Conversely, a nomination-only decision should not silently become a stricter verification gate. D18 has not been confirmed. [Original card, decision 1](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/blob/c7496a78069b5ca3936d6774b1cc1f1d6a1abb6c/docs/qa/grill-me-20261121/orchestra/acceptance-f3496d2f/OWNER_DECISION_CARD_F3496D2F.md)

Please settle these parts together:

| Input | Answer to capture |
| --- | --- |
| Gate location | Optional; pharmacy creation; or before public pharmacist-shift posting |
| Completion condition | Nomination recorded, or the specified verification steps completed |
| Required contacts | Which contact details are mandatory, and whose details they must be |
| Self-nomination | Whether the person setting up/managing the pharmacy may nominate themselves |
| Pending or failed verification | What the pharmacy may continue doing while verification is pending, fails, or requires a corrected nominee |

Use the concrete case of a manager setting up a pharmacy whose proprietor has not responded. Decide whether the manager can finish setup, use existing internal workflows, and publish a public pharmacist shift. Those answers define the gate without treating administrative access as proof of proprietor verification.

**Record:** selected gate; completion evidence; required contacts; self-nomination rule; pending/failure behavior; decision reference and effective date.

## 2. Regional shift audience and escalation

**Decision to record: are custom regions administrative scopes only, or do they also become a shift audience between owner chain and organization?**

The owner-chain structure, the limit of one organization, and custom regional administration are already confirmed. The missing choice concerns audience and escalation behavior. The original card requires preservation of cumulative access and the organization-broadcast restriction. It does not authorize an automatic regional broadcast merely because a region exists. [Original card, decision 2](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/blob/c7496a78069b5ca3936d6774b1cc1f1d6a1abb6c/docs/qa/grill-me-20261121/orchestra/acceptance-f3496d2f/OWNER_DECISION_CARD_F3496D2F.md)

If regions remain administrative only, record that explicitly and retain the existing escalation audiences. If a regional audience is selected, specify:

- Who belongs to the regional audience and how that membership is determined.
- Which region owns a pharmacy's shift when more than one possible administrative relationship exists.
- Where regional access sits in the escalation order and how earlier audiences retain their existing access.
- Whether escalation is manual, scheduled, or both, and the applicable timing.
- Which people receive notices at each stage, while preserving the restriction on organization-wide broadcasts.

Discuss one shift that remains unfilled after the owner-chain stage. Identify exactly who gains access next, when they gain it, and who is notified. Include a pharmacy or worker whose region changes while a shift is open, so current scope cannot be mistaken for an unrestricted historical grant.

**Record:** administrative-only or audience-enabled; membership and owning-region rules; escalation order; timing; notices; treatment of scope changes.

## 3. Minimum locum rate and scope

**Decision to record: should the proposed higher of $50/hour and the applicable Award minimum become the commercial floor, or should a different minimum apply?**

The $50 figure is a proposal retained for the owner's decision. It is not described here as an approved launch rate or as a statement of a current legal entitlement. The applicable Award amount must come from the selected authoritative source for the relevant circumstances. Existing FT/PT scope and agreed rate modes remain intact. [Original card, decision 3](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/blob/c7496a78069b5ca3936d6774b1cc1f1d6a1abb6c/docs/qa/grill-me-20261121/orchestra/acceptance-f3496d2f/OWNER_DECISION_CARD_F3496D2F.md)

The amount and its scope need to be one decision:

| Input | Answer to capture |
| --- | --- |
| Commercial minimum | Approve the retained proposal, or specify a different amount/formula |
| Payment pathway | How it applies to ABN and TFN arrangements |
| Covered roles | Which locum roles/classifications are covered |
| Time bands | How the floor interacts with the applicable time bands and authoritative minimums |
| Rate modes | How each already supported rate mode is validated against the selected floor |

A higher time-band minimum and a non-hourly rate mode should each be included in the worked examples before implementation is accepted. The server must not accept an offer below the approved applicable floor through an alternative client, counteroffer, or rate mode.

**Record:** amount/formula; ABN/TFN scope; covered roles and time bands; rule for every supported rate mode; authoritative source reference.

## 4. Subscriber locum fee schedule

**Decision to record: do subscribers retain $15 per accepted offer, or use an explicitly defined day/worker schedule or discount?**

The original card confirms the standard locum schedule: $30 for one day, $50 for two days, then $20 for each additional day, per worker/post. It identifies the current subscriber unit as $15 per accepted offer and leaves its relationship to the day/worker/post schedule unresolved. Paid-period/grace eligibility remains established. These platform fees are AUD gross totals in the original card and are separate from the worker's pay. [Original card, decision 4](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/blob/c7496a78069b5ca3936d6774b1cc1f1d6a1abb6c/docs/qa/grill-me-20261121/orchestra/acceptance-f3496d2f/OWNER_DECISION_CARD_F3496D2F.md)

The owner can retain the accepted-offer unit, define a subscriber schedule with its own day/worker/post unit, or specify a discount with an explicit calculation basis. No option is preselected here. A discount needs a formula and unit, not only a percentage detached from the booking being charged.

Please settle the treatment of one worker accepting several offers on the same post. Without that rule, splitting a booking into offers could change the subscriber charge unexpectedly. The worked examples should cover one worker on one day, the same worker on multiple days, multiple accepted offers for that worker/post, and a second worker on the same post. Apply the retained paid-period/grace rule consistently rather than adding a new subscription-eligibility decision.

**Record:** selected fee unit; schedule or discount formula; aggregation of multiple offers per worker/post; treatment of additional workers; confirmed paid-period/grace application.

## 5. FT/PT upfront posting-purchase economics

**Decision to record: what does the upfront purchase cost, what entitlement does it buy, and how does that entitlement behave over the posting's lifetime?**

The direction to pay ahead is already approved. The engine is now implemented; the current $80/$40 accepted-offer fees still do not define the upfront posting price. A synthetic engine-test amount is also not a proposed commercial price. The original missing inputs remain the owner's choices. [Original card, decision 5](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/blob/c7496a78069b5ca3936d6774b1cc1f1d6a1abb6c/docs/qa/grill-me-20261121/orchestra/acceptance-f3496d2f/OWNER_DECISION_CARD_F3496D2F.md)

| Input | Answer to capture |
| --- | --- |
| Price and charging unit | Amount and precisely what constitutes one purchase |
| Purchased entitlement | What the purchaser may publish or do with that purchase |
| Later fees | Whether the upfront amount replaces, credits against, or adds to later fees, with the exact allocation rule |
| Payment/publication gate | The confirmed payment condition required before publication |
| Payment failure or uncertainty | How the retained purchase resumes or is resolved without a second charge or an unconfirmed publication |
| No hire or withdrawal | Whether any refund, credit, expiry or retained entitlement applies, and on whose authority |
| Replacement or reopening | Whether the existing purchase covers the change, requires review, or requires a new purchase |
| Subscribers and trials | Any included entitlement, price difference, exclusion or benefit consumption rule |

Work through a paid post that attracts no hire, a withdrawal before and after payment, a replaced worker, and a reopened post. For each, identify the retained purchase, the publication outcome, and any money/credit action. This prevents a disclosure paragraph from being mistaken for an executable refund or credit rule.

After the owner selects the economics, engineering will bind the versioned policy to the existing engine and implement any selected mode that is not yet supported. The same reviewed policy must govern preparation, publication, later booking fees, edits, withdrawal and reopening. Real payment/provider acceptance and production activation remain separate release work; this discussion does not initiate either. [Current explicit operation boundary](../../../../backend/billing/posting_purchase_policy.py)

**Record:** amount/unit; entitlement; later-fee relationship and allocation; publication condition; lifecycle outcome matrix; subscriber/trial rules; version and effective date.

## 6. Authoritative leave entitlement, accrual and enforcement

**Decision to record: which source governs entitlement, who can certify and correct it, and what ordinary-hours evidence and approval basis must the system use?**

Accrual, display and enforcement from launch remain the approved direction. The engine now implements those mechanics behind explicit policy and authority boundaries. D26's unconfirmed deferral did not replace the launch direction. Employees' actual opening amounts and as-of dates are later onboarding data; they are not a reason to describe the engine as unbuilt. [Original card, decision 6](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/blob/c7496a78069b5ca3936d6774b1cc1f1d6a1abb6c/docs/qa/grill-me-20261121/orchestra/acceptance-f3496d2f/OWNER_DECISION_CARD_F3496D2F.md)

The three retained input bundles are:

| Input bundle | Answer to capture |
| --- | --- |
| Authoritative entitlement source | The governing source and covered employment/leave categories; how the correct version is identified |
| Onboarding, certification and correction authority | The source of opening balances and cutover facts; who may certify, import, accrue, adjust or reverse facts; how that authority is evidenced and revoked |
| Ordinary hours and projection | The authoritative work/ordinary-hours evidence and units, and whether approval uses posted balance as of approval or an expressly defined projection |

Select the authoritative source and responsible roles rather than inventing entitlement rates during this discussion. Engineering will derive the applicable calculations from the selected source and preserve their versions and provenance. An owner or manager role alone does not currently grant balance-import or payroll-correction authority. [Current authority boundary](../../../../backend/workforce/leave_balance_policy.py)

The built approval path uses posted balance as of approval. If the selected rule uses projected future accrual, specify the authoritative projection method and evidence so the additional adapter can be implemented. Do not treat elapsed calendar time, a wage rate, or the paid/unpaid leave classification as ordinary-hours evidence. [Current engine mechanics and remaining adapters](LEAVE_BALANCE_ENGINE_PREPARATION_20261201.md)

The worked examples should include an unknown opening, a certified zero opening, sufficient entitlement, insufficient entitlement, a corrected source period, and a changed policy/source while approval is pending. The existing ledger preserves original facts and records authorized compensation; corrections must not silently rewrite the earlier approval or financial records.

**Record:** entitlement source/version and coverage; certification/import/correction roles and evidence; work-hours source and unit; approval/projection basis; cutover approach. Populate each worker's actual opening balance and as-of date during the later onboarding step.

## GPS configuration is a separate operational item

Optional GPS attendance is an original product requirement already authorized for Phase 1. It is not a seventh commercial decision and does not reopen these six choices. The owner's instruction requires an explicit approved configuration before activation if essential thresholds have not already been approved.

The implemented configuration requires a permitted radius, maximum reported accuracy, maximum observation age and challenge lifetime. No production values are selected by this document or inferred from synthetic tests. Record the applicable approved values/source with the GPS activation evidence. PIN and rotating-QR kiosk attendance, manual correction/review, and the ability to complete work without granting location permission remain part of the retained workflow. The GPS evidence does not establish that a device is immune to spoofing. See the [Phase 1 GPS report](PHASE1_GPS_ATTENDANCE_20261201.md) in the integrated candidate for its configuration and verification limits.

## How Phase 2 closes

Capture each decision above with its exact selected scope, source, effective date and owner approval reference. An unanswered part stays explicitly unresolved; engineering details such as ordinary schemas, locking, retries, transport and interface controls can continue without becoming extra owner decisions.

Implement the approved policy in the existing owning domains, add concrete examples covering the chosen rules and refusals, and independently verify the resulting behavior. Use the current candidate and source-bound results rather than promoting older evidence. Once all six decisions and their implementations are complete, run the final cumulative Full Senior Package Testing reserved by the owner for that stage. Main merge, production deployment, live money actions and app-store publication still require their own explicit authorization.

### Decision record for the meeting

| Decision | Selected policy / source | Open detail, if any | Owner approval reference / effective date |
| --- | --- | --- | --- |
| 1. Proprietor gate | Pending owner decision | — | — |
| 2. Regional audience | Pending owner decision | — | — |
| 3. Locum minimum | Pending owner decision | — | — |
| 4. Subscriber fees | Pending owner decision | — | — |
| 5. FT/PT purchase economics | Pending owner decision | — | — |
| 6. Leave authority and calculation | Pending owner decision | — | — |

This record contains no assumed approval. The GPS threshold record belongs with the separate Phase 1 operational configuration evidence.
