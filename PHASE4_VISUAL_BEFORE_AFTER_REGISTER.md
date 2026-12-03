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

## Wave 2 paired portfolio

These are actual local browser renders with the same synthetic persona, viewport, theme and state, not design mockups. Each pair below was inspected. The tested identifiers identify the source in each lane, not installed-app proof.

| Screen | Before | After | Review judgement |
|---|---|---|---|
| Web owner wizard, Dates, 390 dark | [Before](visual/wave-02/web-posting-390-dark-before.png) | [After](visual/wave-02/web-posting-390-dark-after.png) | Calendar dark styling makes day text and controls readable; focused step stays below fixed header; current and next stage are visible. |
| Web owner roster, empty week, 390 dark | [Before](visual/wave-01/web-roster-390-dark.png) | [After](visual/wave-02/web-roster-390-dark-after.png) | Removed a zero-state dashboard within the roster. Planner actions fit in the first viewport, without changing them. |
| Web booking confirmation, pending reduction, 390 light | [Before](visual/wave-02/web-booking-390-light-before.png) | [After](visual/wave-02/web-booking-390-light-after.png) | Decision facts are scannable: platform fee first, original booked schedule separate from pending proposed times. Terms remain in the scrollable review. The fixture reached checkout only. |
| Expo cancellation booking selection, 320 CSS px | [Before — RNW](visual/wave-02/expo-cancellation-320-rnw-before.png) | [After — RNW](visual/wave-02/expo-cancellation-320-rnw-after.png) | Long pharmacy name and worker remain readable; visible Select and local date separate the action and metadata. These are actual Expo UI components rendered on Web, not installed iOS or Android. |
| Kiosk error and PIN, 390 | [Before](visual/wave-02/kiosk-390-failure-before.png) | [After](visual/wave-02/kiosk-390-failure-after.png) | Clock-in comes first. Retry and alternate PIN entry no longer sit underneath secondary break controls. See [1280px ready](visual/wave-02/kiosk-1280-ready-after.png) for the full keypad in a mocked Tauri bridge. |

Baseline source is `c2e377f709f281377546282cc54298187f9a0c58`. Updated posting surfaces land through `2ec94519`, Expo cancellation through `0bf13538`, kiosk through `94e5a529`, and roster after-image is the exact combined `aa390ebc` build. The decision source is included at Wave 2 `aa390ebc`; use exact combined run results separately.
