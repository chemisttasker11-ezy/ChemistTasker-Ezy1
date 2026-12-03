# Phase 4 visual register — in progress

This is a curated checkpoint, not the final acceptance portfolio. All captures are actual local renders or labelled real-component browser proxies; fixtures are synthetic. A standalone capture is not before/after proof.

| Surface and state | Original | Updated or reference | Visual judgement and remaining work |
|---|---|---|---|
| Public Next home, anonymous, 390px, light | [Before](visual/wave-01/public-390-before.png) | [After](visual/wave-01/public-390-after.png) | The two-by-two role links read as a set of destinations, rather than three tags and an orphan. The image caption no longer covers the subject. The hero still does not tell a first-time visitor the concrete difference between an Explorer and a pharmacy-team account; verify the destination screens and first-run comprehension separately. |
| Web workforce roster, empty owner week, 390px, dark | No matched original in this bundle | [Current](visual/wave-01/web-roster-390-dark.png) | Add shift is legible and the theme now holds through the app frame. The week summary still consumes a large part of the first screen and nests three zero-count boxes before the planner. Compare matched empty, populated and exception-heavy views before any density changes. |
| Expo navigation shell, 390 CSS px browser | No matched original in this bundle | [RNW layout proxy](visual/wave-01/expo-tab-shell-390-rnw.png) | The visible selected tab remains distinct from the raised role action. This is an isolated component render, not the installed screen. Actual OS safe areas, large text, back behaviour, TalkBack and VoiceOver remain no-evidence. |
| Kiosk, 390px, QR unavailable | No matched original in this bundle | [Web kiosk recovery](visual/wave-01/kiosk-390-qr-unavailable.png) | QR failure has a direct read-only recovery action, but a full-height break panel and bright action glows compete with clock-in and the prerequisite paragraph occupies too much PIN space. Check on 1280px kiosk as well; do not trade operator safety for lower visual density. This is not signed Windows or native device evidence. |

## Source and evidence boundary

- Current integrated wave-1 source: `c2e377f709f281377546282cc54298187f9a0c58`, tree `235be1934e54de1b5e4de5366cd5c5db648b5389`.
- Public comparison is the retained wave-1 original and updated route; final public paths are unchanged since the reviewed wave-1 implementation. Expo/kiosk screenshots are retained lane artifacts; use the [wave report](PREMIUM-FRONTEND-WAVE-01.md) for the pinned build/test claims and limits, not screenshots as release proof.
- Relevant release claims remain unverified: installed Android and iOS, physical devices, signed Windows kiosk, real providers, reconciled Phase 3 and full exact-candidate acceptance.
