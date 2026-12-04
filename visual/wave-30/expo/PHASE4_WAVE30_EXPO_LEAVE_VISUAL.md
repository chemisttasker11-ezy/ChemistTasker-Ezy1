# Phase 4 Wave 30 | Expo My leave visual composition

**Route:** Expo `/my-leave`; baseline a7e30e3b, isolated final candidate 437293c4. [Exact source and trees](source.txt). This is a presentation-only pass. It leaves the data/permission/mutation boundaries and Wave29 partial-read logic unchanged.

**Design:** The older worker screen had a small action floating alone in the navigation strip and repeated the same action in its verified-empty card. The violet calendar intro now puts the same primary action with its navy Outfit heading and short orienting line. There is no gradient or illustration consuming task space. The compact sticky navigation and Back remain in the owning shell. Existing status hues are retained beside the leave types at ordinary width; the date lines read as a group and can wrap without dropping time zone, pharmacy name, overlap, notes, approval, amounts or cancellation. The action is still only offered to accepted members; a nonmember sees the existing explanation without gaining an action.

| Actual matched RNW states | Before → after |
|---|---|
| Healthy, 320 px | [Before](before/healthy-320.png) → [After](after/healthy-320.png) |
| Healthy, 390 px | [Before](before/healthy-390.png) → [After](after/healthy-390.png) |
| Healthy, 320 px, 130% CSS zoom | [Before](before/healthy-320-130pct.png) → [After](after/healthy-320-130pct.png) |
| Healthy, 390 px, 130% CSS zoom | [Before](before/healthy-390-130pct.png) → [After](after/healthy-390-130pct.png) |
| Confirmed empty, 320 px | [Before](before/empty-320.png) → [After](after/empty-320.png) |
| Same account with no leave-eligible pharmacy, 320 px | [Before](before/empty-unauthorised-320.png) → [After](after/empty-unauthorised-320.png) |
| Balance lookup unavailable, 320 px | [Before](before/partial-balances-320.png) → [After](after/partial-balances-320.png); [below-fold section](before/partial-balances-section-320.png) → [After](after/partial-balances-section-320.png) |
| Requests lookup unavailable, 320 px | [Before](before/partial-requests-320.png) → [After](after/partial-requests-320.png); [confirmed balance](before/partial-requests-balance-section-320.png) → [After](after/partial-requests-balance-section-320.png) |
| Representative unchanged ParityPage default, 320 px | [Before](before/parity-control-320.png) → [After](after/parity-control-320.png), byte-identical |

The first Annual leave header remains at y249 at default 320 and 390. Sick leave starts **29 px earlier** at both. At 390/130%, the first heading advances 2 px and second heading advances 4 px. At 320/130%, protecting the legibility and enlarged target means the intro button wraps to a separate row, moving the first item 42 px lower versus the old separated navigation button. No facts or horizontal space are clipped; the enlarged action remains 57 physical pixels high. At ordinary sizes its 44 px minimum replaces a floating 40 px target and duplicate empty-state action. Default ParityPage control compares byte-identically at all four width/scale pairs.

[Mounted](mounted.log): 58/58; [Expo types](typecheck.txt): pass. The mounted harness was aligned to real header, role, native and Web formatter dependencies without changing product behavior. The duplicate CTA assertion checks that the existing draft, submit failure, and cleanup test opens the actual new action instead of a stubbed path. Matched synthetic browser verification covers the healthy/nonempty, healthy/empty, nonmember, reciprocal partial outage and keyboard recovery cases; no mutations or provider writes were made. The existing eligible path opens Request leave with keyboard Enter; Submit was not invoked in RNW. [320 measurements and scoped axe](after/checks-320.json), [390](after/checks-390.json), [320 zoom](after/checks-320-130pct.json), [390 zoom](after/checks-390-130pct.json). The 130% browser scale is not native Dynamic Type evidence. Real browser Lucide glyph equivalents are used for consistent Back, calendar and error symbols; native gestures, hardware, screen-reader behavior and installed device verification are deliberately separate.

**Replay:** extract [fixture](fixture.tar.gz). Point `CT_PRODUCT` at checkout with project dependencies, `CT_EVIDENCE` at a fresh local output directory, `CT_CHROMIUM` at Chromium, and `CT_AXE` at the local axe script. Run `bash fixture/replay.sh`. For the Wave30 candidate use `CT_VISUAL_CANDIDATE=1` to assert its single CTA and keyboard path. Baseline uses the same fixture without that flag, no network provider calls.
