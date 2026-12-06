# ChemistTasker Phase 4 progress

**109 of 546 routes have scoped checks.** All five lanes delivered their first integrated slice: Web team cover and pharmacy-pinned attendance; Expo invoice recording and status recovery; Next auth handoff; kiosk clock and break receipts; and a shared recovery treatment on selected-period timesheets. This adds six exact scoped route keys to the prior 103, not six accepted journeys.

| Platform | Scoped / inventory |
| --- | --- |
| Expo | 45 / 304 |
| Vite | 47 / 193 |
| Next | 16 / 48 |
| Kiosk | 1 / 1 |

The count is the distinct union of platform and canonical route, not a completion percentage. Kiosk has scoped renderer evidence, not installed acceptance. Full end-to-end journeys and installed Android, iOS and Windows testing remain open.

[Whole-project delivery tracker](PHASE4_DELIVERY_TRACKER.md) · [Accelerated plan](delivery/ChemistTasker-Phase-4-Accelerated-Plan.md)

[Wave A lane ownership](delivery/WAVE_A.md) · [Recovered proof scopes](delivery/WAVE_A_BASELINE_EVIDENCE.csv)

Recovery and evidence, in replay order:

1. [Original route inventory](phase4-route-inventory.csv) and [original linked evidence](PHASE4_EXACT_ROUTE_EVIDENCE_INDEX.csv): 69 distinct keys.
2. [Integrated source recovery checkpoint](phase4-checkpoints/771886db3a247aea825503e665f583fcd6486989/README.md) and [route evidence delta](phase4-checkpoints/771886db3a247aea825503e665f583fcd6486989/route-evidence-delta.csv): 32 additional keys, from 40 rows.
3. [Employment history checkpoint](phase4-checkpoints/b2978093c56261547e494717f2c2f4700f23149c/README.md) and [state delta](phase4-checkpoints/b2978093c56261547e494717f2c2f4700f23149c/route-evidence-delta.csv): no new route key.
4. [Isolated main reconciliation](phase4-checkpoints/ed483d8a060062a3773bfcbf0405c7b306105137/README.md): no new route key; verifies the existing patches also restore the exact new product tree over main aa8c9cf.
5. [Exact worker roster entries](phase4-checkpoints/eb1b87a363e16001b387bda667ff3230021df1ff/README.md) and [route evidence](phase4-checkpoints/eb1b87a363e16001b387bda667ff3230021df1ff/route-evidence-delta.csv): two new mounted Expo route keys; no installed claim.
6. [First integrated Wave A delivery](phase4-checkpoints/1c619a1aeb33f31bb0f9003b352ce55dabafb536/README.md) and [route evidence](phase4-checkpoints/1c619a1aeb33f31bb0f9003b352ce55dabafb536/route-evidence-delta.csv): 6 new scoped keys.
