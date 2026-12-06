# Confirm the exact roster publication after a lost response without replay

Previous exact product source recorded in backup: `97566ba44a2643677b405a223cc7e21dfe06116d` (tree `9a06d6822f89e8fbf06ab20426ecc164edfe13c3`).

New exact product source: `8ea50a731eb56549e2c5f8a0e28d672720efb26d`.

Expected tree: `563520783b973630081c741596a581cbf6940c66`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Web J06: organisation manager roster → prepared cover
- Baseline: 1c66bb2b29cc03a8cd0b88d6f08470f54583db31. One intentional defect-characterisation case passed: the fixture commits the republish then loses the reply, the update action becomes enabled again and no explicit status check runs. The test never presses the enabled duplicate.
- Candidate: b124c3ac38d4b83cebd0ed1d43bea10184198534 (tree f9dc25e1470a12668853f7e46703150861992676). Vite build, application TypeScript, and all three Chromium cases passed. See the reports, run logs and exit codes next to this receipt.
- Connected case: manager with selected pharmacy 102 opens approved leave and its prepared roster cover on the pharmacy-local day, explicitly publishes slot 77 with no notification, then the reply is lost. After close/reopen the action is still blocked. A 503 and a wrong-slot read cannot clear uncertainty; only the exact roster record clears it. The fixture asserts there was exactly one republish POST. The eligible worker can see the newly published detail without seeing the leave worker; a foreign-scope worker cannot.
- Separate retained-approved-leave case: actual warning contract and deliberate review acknowledgement remain intact, with the original no-notification choice. It does not share the prepared-cover slot fixture.
- Separate mismatch case: a nominal success for the wrong slot never reports success; the exact current unpublished read restores the original reviewed action and choice without sending it.
- Matched 1440px branch captures and the 390px candidate are in the receipt directories and visual comparison. Reviewed at these widths: the existing branded roster, typography and leave state remain intact; the primary recovery is plainly distinct from a write, with visible focus and no decorative motion. This is a scoped manual visual check, not an independent visual or accessibility audit.
- All data and sessions are loopback browser fixtures; no live pharmacy, provider notification, payment, worker booking, actual delivery, deployed staging, installed device or complete J06 acceptance tested. The three routes already have scoped receipts overall: no new route count credit.

Independent narrow frame review: existing navy/violet shell and typography retained, recovery state and keyboard focus visible, only the safe check or close is offered. Three previously scoped routes covered more deeply, no actual rostering, live provider or release action.
