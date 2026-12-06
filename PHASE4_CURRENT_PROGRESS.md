# ChemistTasker Phase 4 progress

**159 of 546 routes have scoped checks.** Expo roster planner and operations offer same-scope retry or dashboard access instead of showing a false empty or editable roster.

| Platform | Scoped / inventory |
| --- | --- |
| Expo | 63 / 304 |
| Vite | 59 / 193 |
| Next | 36 / 48 |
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
7. [Wave A timesheet period scope follow-up](phase4-checkpoints/18175f0d7fe041d8c7c1e3a537577fa4f53e3fcd/README.md) and [route evidence](phase4-checkpoints/18175f0d7fe041d8c7c1e3a537577fa4f53e3fcd/route-evidence-delta.csv): 0 new scoped keys.
8. [Wave A mobile booking-to-invoice handoff](phase4-checkpoints/8ed4779bf31fc27c20a7c6d8976810e6d9a9e07f/README.md) and [route evidence](phase4-checkpoints/8ed4779bf31fc27c20a7c6d8976810e6d9a9e07f/route-evidence-delta.csv): 2 new scoped keys.
9. [Wave A mobile My Hours access and recovery](phase4-checkpoints/70b082f5670f8af6f226bfa21255ca019071cd39/README.md) and [route evidence](phase4-checkpoints/70b082f5670f8af6f226bfa21255ca019071cd39/route-evidence-delta.csv): 1 new scoped keys.
10. [Wave A public Manager invitation handoff](phase4-checkpoints/03f63f7ae103f13e92536750321cd4cac4e446e1/README.md) and [route evidence](phase4-checkpoints/03f63f7ae103f13e92536750321cd4cac4e446e1/route-evidence-delta.csv): 1 new scoped keys.
11. [Wave A narrow public account navigation](phase4-checkpoints/47c20980fa1486e0a1f0743120e19a1be3bb2bad/README.md) and [route evidence](phase4-checkpoints/47c20980fa1486e0a1f0743120e19a1be3bb2bad/route-evidence-delta.csv): 1 new scoped keys.
12. [Wave A kiosk receipt privacy and focus](phase4-checkpoints/c5e12118e09fee28cf78c00bfa0088ffe0bffcfa/README.md) and [route evidence](phase4-checkpoints/c5e12118e09fee28cf78c00bfa0088ffe0bffcfa/route-evidence-delta.csv): 0 new scoped keys.
13. [Wave A public reference link recovery](phase4-checkpoints/237deb802153718bc4dfcd12e3d958248f16079d/README.md) and [route evidence](phase4-checkpoints/237deb802153718bc4dfcd12e3d958248f16079d/route-evidence-delta.csv): 2 new scoped keys.
14. [Wave A Expo worker booking recovery](phase4-checkpoints/c4e57ccc8ce2ae4bace36cf3c4b3ed12f33040fc/README.md) and [route evidence](phase4-checkpoints/c4e57ccc8ce2ae4bace36cf3c4b3ed12f33040fc/route-evidence-delta.csv): 1 new scoped keys.
15. [Wave A Web cancellation invoice recovery](phase4-checkpoints/69e2dfe9f4a85e91246b3dc165c8824a2030f09a/README.md) and [route evidence](phase4-checkpoints/69e2dfe9f4a85e91246b3dc165c8824a2030f09a/route-evidence-delta.csv): 1 new scoped keys.
16. [Wave A Expo larger-text booking cards](phase4-checkpoints/875bd28dac6096594e6365e82e017ab720979bb6/README.md) and [route evidence](phase4-checkpoints/875bd28dac6096594e6365e82e017ab720979bb6/route-evidence-delta.csv): 0 new scoped keys.
17. [Phase 4 sync with approved mobile dependency patch](phase4-checkpoints/265a260fc2fbecb1ac37907c0562ebf71d935280/README.md) and [route evidence](phase4-checkpoints/265a260fc2fbecb1ac37907c0562ebf71d935280/route-evidence-delta.csv): 0 new scoped keys.
18. [Wave A Expo worker attendance correction polish](phase4-checkpoints/f21f2f5db1476b20f513d10c824375ca7006121f/README.md) and [route evidence](phase4-checkpoints/f21f2f5db1476b20f513d10c824375ca7006121f/route-evidence-delta.csv): 1 new scoped keys.
19. [Wave A kiosk feedback and shared attendance design QA](phase4-checkpoints/8f5989f99dadec87dcfb968060a16519a08d436d/README.md) and [route evidence](phase4-checkpoints/8f5989f99dadec87dcfb968060a16519a08d436d/route-evidence-delta.csv): 0 new scoped keys.
20. [Wave A public mobile verification visual polish](phase4-checkpoints/ab6417a3a4ebe17c5d7b6deb811a14d7282fe804/README.md) and [route evidence](phase4-checkpoints/ab6417a3a4ebe17c5d7b6deb811a14d7282fe804/route-evidence-delta.csv): 1 new scoped keys.
21. [Wave A Web attendance timeline visual polish](phase4-checkpoints/57aec10de9fbb54f2461fbd39daa40fdd904ab42/README.md) and [route evidence](phase4-checkpoints/57aec10de9fbb54f2461fbd39daa40fdd904ab42/route-evidence-delta.csv): 1 new scoped keys.
22. [Wave A public password reset and expired-link recovery](phase4-checkpoints/e508b607de4ecb58a63ac47d172966acc2d5591d/README.md) and [route evidence](phase4-checkpoints/e508b607de4ecb58a63ac47d172966acc2d5591d/route-evidence-delta.csv): 1 new scoped keys.
23. [Wave A worker PIN and kiosk manager access clarity](phase4-checkpoints/7772d302b52dc3f2cc5c9a17f786aba6eb1a8757/README.md) and [route evidence](phase4-checkpoints/7772d302b52dc3f2cc5c9a17f786aba6eb1a8757/route-evidence-delta.csv): 1 new scoped keys.
24. [Wave A Web rostered recovery confirmation](phase4-checkpoints/88f2b9407df1249c724ba0bd20aeaf14f9fd5a02/README.md) and [route evidence](phase4-checkpoints/88f2b9407df1249c724ba0bd20aeaf14f9fd5a02/route-evidence-delta.csv): 0 new scoped keys.
25. [Phase 4 sync with verified staging fix](phase4-checkpoints/870013abf49f46b93fb34ffec8ee33ef64a8bb3a/README.md) and [route evidence](phase4-checkpoints/870013abf49f46b93fb34ffec8ee33ef64a8bb3a/route-evidence-delta.csv): 0 new scoped keys.
26. [Wave A exact Public Community sign-in handoff](phase4-checkpoints/1f2d18f061a9aa4a19a6ea7b4bb2b185373bc523/README.md) and [route evidence](phase4-checkpoints/1f2d18f061a9aa4a19a6ea7b4bb2b185373bc523/route-evidence-delta.csv): 1 new scoped keys.
27. [Wave A attendance PIN recovery on Web and kiosk](phase4-checkpoints/877115a9e89324f0428e671f7c78d1f86fee4ddf/README.md) and [route evidence](phase4-checkpoints/877115a9e89324f0428e671f7c78d1f86fee4ddf/route-evidence-delta.csv): 1 new scoped keys.
28. [Wave A Expo attendance review queue clarity](phase4-checkpoints/3e1ae64eb1cbd7f469041cdca6a7ffa8d350aa6f/README.md) and [route evidence](phase4-checkpoints/3e1ae64eb1cbd7f469041cdca6a7ffa8d350aa6f/route-evidence-delta.csv): 1 new scoped keys.
29. [Wave A kiosk mixed attendance sync outcomes](phase4-checkpoints/80324ca202651a37941111a7cadb03ac27e32bbc/README.md) and [route evidence](phase4-checkpoints/80324ca202651a37941111a7cadb03ac27e32bbc/route-evidence-delta.csv): 0 new scoped keys.
30. [Wave A Public publishing invitation recovery](phase4-checkpoints/82459e43847dde8921ed44d9ff9b4d8555bd732a/README.md) and [route evidence](phase4-checkpoints/82459e43847dde8921ed44d9ff9b4d8555bd732a/route-evidence-delta.csv): 1 new scoped keys.
31. [Wave A Expo attendance hub legibility and status](phase4-checkpoints/14ad6c07e291dc133b3995c56883886d53c092e5/README.md) and [route evidence](phase4-checkpoints/14ad6c07e291dc133b3995c56883886d53c092e5/route-evidence-delta.csv): 1 new scoped keys.
32. [Wave A organization attendance wrapper and access heading](phase4-checkpoints/5277267e236bbe4013f2df3838e9c97067399f5d/README.md) and [route evidence](phase4-checkpoints/5277267e236bbe4013f2df3838e9c97067399f5d/route-evidence-delta.csv): 1 new scoped keys.
33. [Wave A scoped Web invoice recovery](phase4-checkpoints/dacc611ed8ea3a0e4d0f6cbe605227943e51c0b2/README.md) and [route evidence](phase4-checkpoints/dacc611ed8ea3a0e4d0f6cbe605227943e51c0b2/route-evidence-delta.csv): 2 new scoped keys.
34. [Wave A kiosk staff PIN recovery](phase4-checkpoints/356187c9f19c96ee8d50362c7053b74733d3a145/README.md) and [route evidence](phase4-checkpoints/356187c9f19c96ee8d50362c7053b74733d3a145/route-evidence-delta.csv): 0 new scoped keys.
35. [Wave A Public checkout return clarity](phase4-checkpoints/200002a820899ff4049a2ce360f4cadc164b8fae/README.md) and [route evidence](phase4-checkpoints/200002a820899ff4049a2ce360f4cadc164b8fae/route-evidence-delta.csv): 1 new scoped keys.
36. [Wave A Expo received invoice states](phase4-checkpoints/8a2ef943db72dc300859d581fd9f2ed0212fe929/README.md) and [route evidence](phase4-checkpoints/8a2ef943db72dc300859d581fd9f2ed0212fe929/route-evidence-delta.csv): 1 new scoped keys.
37. [Wave A compact native invoice dates](phase4-checkpoints/492dabcd1af162b10dec5c88d22a66fc9f1c3592/README.md) and [route evidence](phase4-checkpoints/492dabcd1af162b10dec5c88d22a66fc9f1c3592/route-evidence-delta.csv): 0 new scoped keys.
38. [Wave A Expo expense receipt recovery](phase4-checkpoints/80720ab0b91513ff9683875f05a6f8e5ec1d0fab/README.md) and [route evidence](phase4-checkpoints/80720ab0b91513ff9683875f05a6f8e5ec1d0fab/route-evidence-delta.csv): 1 new scoped keys.
39. [Wave A Public dashboard handoff](phase4-checkpoints/e8d90528f7356ab8f14e9f3c8f8846da565575fa/README.md) and [route evidence](phase4-checkpoints/e8d90528f7356ab8f14e9f3c8f8846da565575fa/route-evidence-delta.csv): 1 new scoped keys.
40. [Wave A kiosk break-list recovery](phase4-checkpoints/a64fa612766ca3b95cacab6671db816ed86c7ab6/README.md) and [route evidence](phase4-checkpoints/a64fa612766ca3b95cacab6671db816ed86c7ab6/route-evidence-delta.csv): 0 new scoped keys.
41. [Wave B Web worker shift detail recovery](phase4-checkpoints/d41b73ad426bfe31f695be11a620af8dac09b261/README.md) and [route evidence](phase4-checkpoints/d41b73ad426bfe31f695be11a620af8dac09b261/route-evidence-delta.csv): 2 new scoped keys.
42. [Wave B connected public-to-worker sign-in proof](phase4-checkpoints/0410253a21dbd94f7606828a8f036a09ff28e6b4/README.md) and [route evidence](phase4-checkpoints/0410253a21dbd94f7606828a8f036a09ff28e6b4/route-evidence-delta.csv): 0 new scoped keys.
43. [Wave B Expo worker shift detail recovery](phase4-checkpoints/3c78570b1cb3e9003a109ce0beb65695e7fd8928/README.md) and [route evidence](phase4-checkpoints/3c78570b1cb3e9003a109ce0beb65695e7fd8928/route-evidence-delta.csv): 1 new scoped keys.
44. [Wave B kiosk PIN setup keyboard focus](phase4-checkpoints/df2afca4e41e00c743ba597dcdc67fd866ea78b9/README.md) and [route evidence](phase4-checkpoints/df2afca4e41e00c743ba597dcdc67fd866ea78b9/route-evidence-delta.csv): 0 new scoped keys.
45. [Reconcile Phase 4 with reviewed main](phase4-checkpoints/5b0816b50cd260dcb9a393baac9d30c43f89f44e/README.md) and [route evidence](phase4-checkpoints/5b0816b50cd260dcb9a393baac9d30c43f89f44e/route-evidence-delta.csv): 0 new scoped keys.
46. [Web selected-shift application and accessibility](phase4-checkpoints/f56a3b6171fea6085f577aeda8ae4bfd1028af86/README.md) and [route evidence](phase4-checkpoints/f56a3b6171fea6085f577aeda8ae4bfd1028af86/route-evidence-delta.csv): 1 new scoped keys.
47. [Desktop kiosk pairing recovery](phase4-checkpoints/de40763af8c3b0b1e4815512bf0c2016a67ba30a/README.md) and [route evidence](phase4-checkpoints/de40763af8c3b0b1e4815512bf0c2016a67ba30a/route-evidence-delta.csv): 0 new scoped keys.
48. [Public journal and news recovery](phase4-checkpoints/6daf1635cecd4016f24383ea8d83e95b27adde89/README.md) and [route evidence](phase4-checkpoints/6daf1635cecd4016f24383ea8d83e95b27adde89/route-evidence-delta.csv): 4 new scoped keys.
49. [Expo posting workspace and private draft recovery](phase4-checkpoints/f0b322ddc16f4c1f6f57c74496f9348232261486/README.md) and [route evidence](phase4-checkpoints/f0b322ddc16f4c1f6f57c74496f9348232261486/route-evidence-delta.csv): 3 new scoped keys.
50. [Organization shift draft recovery and compact role choices](phase4-checkpoints/89000d53e15b72c84b5b39839687735153ad5e1f/README.md) and [route evidence](phase4-checkpoints/89000d53e15b72c84b5b39839687735153ad5e1f/route-evidence-delta.csv): 1 new scoped keys.
51. [Compact Shift Breakdown visual reflow](phase4-checkpoints/85a756fa19590fa1be7b0afa10985d3224c0aa6f/README.md) and [route evidence](phase4-checkpoints/85a756fa19590fa1be7b0afa10985d3224c0aa6f/route-evidence-delta.csv): 0 new scoped keys.
52. [Restore kiosk attendance VM verification](phase4-checkpoints/7fb2b05ce4e447540debaa17976621a9fdb02e70/README.md) and [route evidence](phase4-checkpoints/7fb2b05ce4e447540debaa17976621a9fdb02e70/route-evidence-delta.csv): 0 new scoped keys.
53. [Public learning recovery and resource routes](phase4-checkpoints/8501cc2204693a0bdd1fc63643d0db720f2711cb/README.md) and [route evidence](phase4-checkpoints/8501cc2204693a0bdd1fc63643d0db720f2711cb/route-evidence-delta.csv): 3 new scoped keys.
54. [Expo feedback route recovery and parity](phase4-checkpoints/d44499cd1f99345d345c20d0fee02ef3cb970901/README.md) and [route evidence](phase4-checkpoints/d44499cd1f99345d345c20d0fee02ef3cb970901/route-evidence-delta.csv): 2 new scoped keys.
55. [Restore manager attendance and local-time test fixtures](phase4-checkpoints/913594414cfa2fdb1eee9927d3126f26449c8cca/README.md) and [route evidence](phase4-checkpoints/913594414cfa2fdb1eee9927d3126f26449c8cca/route-evidence-delta.csv): 0 new scoped keys.
56. [Recover the public publishing workspace without changing access](phase4-checkpoints/c4f5e613c4081c1a08e1ca5081a3359dc974f6a4/README.md) and [route evidence](phase4-checkpoints/c4f5e613c4081c1a08e1ca5081a3359dc974f6a4/route-evidence-delta.csv): 1 new scoped keys.
57. [Web shift review: full compact times and fee retry focus](phase4-checkpoints/c93a676952caa3eff4a2a4157010c6eb200c6583/README.md) and [route evidence](phase4-checkpoints/c93a676952caa3eff4a2a4157010c6eb200c6583/route-evidence-delta.csv): 0 new scoped keys.
58. [Expo posting dates stay readable from entry to preview](phase4-checkpoints/0c26006777cc8739f23d657441dcef8f1ab81f2b/README.md) and [route evidence](phase4-checkpoints/0c26006777cc8739f23d657441dcef8f1ab81f2b/route-evidence-delta.csv): 0 new scoped keys.
59. [Public community navigation and contextual recovery](phase4-checkpoints/108b77856e0c54ec186cebe42676792ab89101b5/README.md) and [route evidence](phase4-checkpoints/108b77856e0c54ec186cebe42676792ab89101b5/route-evidence-delta.csv): 3 new scoped keys.
60. [Restore Shared Core team-cover acceptance fixture](phase4-checkpoints/4da6b090883b3dfe460c816885b8609eee85ec37/README.md) and [route evidence](phase4-checkpoints/4da6b090883b3dfe460c816885b8609eee85ec37/route-evidence-delta.csv): 0 new scoped keys.
61. [Organization roster recovery stays on the selected pharmacy](phase4-checkpoints/2f0b6970096fafd5c2edcccefaf5ac8a47657bfd/README.md) and [route evidence](phase4-checkpoints/2f0b6970096fafd5c2edcccefaf5ac8a47657bfd/route-evidence-delta.csv): 1 new scoped keys.
62. [Kiosk can clear details without replaying uncertain attendance](phase4-checkpoints/3b26e51cac964228c4264e451ee42720dda6260e/README.md) and [route evidence](phase4-checkpoints/3b26e51cac964228c4264e451ee42720dda6260e/route-evidence-delta.csv): 0 new scoped keys.
63. [Expo manager roster keeps failed reads distinct from empty schedules](phase4-checkpoints/aec4d32b397cf4ea35eb0cc475f7a2083db8b447/README.md) and [route evidence](phase4-checkpoints/aec4d32b397cf4ea35eb0cc475f7a2083db8b447/route-evidence-delta.csv): 2 new scoped keys.
