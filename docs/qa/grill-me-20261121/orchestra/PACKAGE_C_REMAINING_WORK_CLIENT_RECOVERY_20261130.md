# Package C remaining-work client recovery — 30 November 2026

Mode: focused implementation and Light Senior Review; cumulative Full Senior Package Testing remains a separate gate.

## Source and contract

Reconstructed client slice on `fea39d47` (the local cherry-pick of the integration lead's `84fba41b` shared cancellation controller), descended from PR #281 source `974c4dba`. The original interrupted dirty worktree files were not recoverable in this lane; this is a tested reconstruction against the agreed M8 backend contract, not a claim to reproduce unknown bytes.

Vite and native case cards expose `prepare_remaining` only when the canonical case allows it. The user must choose an explicit pharmacy-local minute, the remaining unpaid break (including explicit zero), and the attestation. A shared conversion rejects invalid dates, DST gaps/folds, before-window or non-future starts, and unpaid breaks that consume the entire remaining interval. Both clients recheck time at submission. Native uses the existing guarded date/time modals.

The server remains the authority over eligibility, original accepted history, replacement slots and financial outcomes. Preparing a window is not represented as a confirmed worker or refund. Web and native booking-term dialogs also disclose the backend's frozen `unpaid_break_minutes` for each occurrence, including zero. Historical terms without that field are not relabelled as zero.

## Recovery and privacy

The shared controller retains the exact pending input and request key. Client cards restore those inputs and lock editing after an uncertain write. They may replay the same request after eligibility or time changes; an OPEN/empty replacement-mapping read does not invent a refusal. A matching readback clears the pending form and displays the replacement window. Old picker, input and confirm callbacks are fenced by case/account/session authority.

A refreshed list omitting a case does not retain its private last-known card. The pending session input survives so that a later authorized case can restore its exact retry. This preserves the explicit authority boundary when omission may mean revoked access.

## Executed evidence

Runtime: isolated Node 22.23.5; global `NODE_PATH` removed; installed locked project dependencies. No provider or live-data calls.

| Check | Result |
| --- | --- |
| New web remaining-work controls on prior UI | EXPECTED RED: all 4 new cases failed before reconstruction |
| New native remaining-work controls on prior UI | EXPECTED RED: all 4 new cases failed before reconstruction |
| New web/native frozen-break disclosures on prior dialogs | EXPECTED RED: both new cases failed |
| Shared remaining-minute contracts | PASS: 23 / 23 |
| Vite cancellation + cross-client offer requirement/terms cohort | PASS: 70 / 70, zero skipped |
| Native actual cancellation screen and controller cohort | PASS: 23 / 23, zero skipped |
| Shared TypeScript build | PASS |
| Vite app and Expo TypeScript checks | PASS |
| Patch whitespace | PASS |

The UI tests execute shipped components and the real shared cancellation controller. They replace rendering/network/session/platform ports, not the remaining-work logic or validation. New cases cover explicit controls, invalid and ambiguous minutes, missing/fractional/excessive breaks, stale session and account callbacks, uncertain acknowledgement, empty and changed-eligibility reads, unchanged retry body/key, matching readback, and per-occurrence frozen-break disclosure. Existing cancellation and offer assertions remain intact.

Hosted browser/native acceptance must still run on the cumulative integrated candidate. Local Playwright's standard Chromium download was refused by the network; no alternate download route was attempted. Type checks and component harnesses do not certify physical-device or browser interaction acceptance.
