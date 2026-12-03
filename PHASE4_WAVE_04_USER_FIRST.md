# Wave 4 — clearer next actions for staff, workers and managers

The original Phase 4 Playbook remains the journey, safeguard and confirmation authority. The premium guide adds a visible standard: ordinary people should recognise the task and next step before confronting internal process language. No attempt to simplify lets the interface overstate a result, hide dates or money, or alter permission.

## Actual application visuals

Synthetic baseline `8207ad7dc57c3a31fb799fce2fbe8c7ee19aa3b9`. All pairs are actual app browser renders or explicitly labelled Expo component proxies, not designs presented as implementation.

| Surface | Before and after | Evidence judgement |
|---|---|---|
| Staff kiosk, 1280×800 ready | [Before](visual/wave-04/kiosk-1280-before.png), [After](visual/wave-04/kiosk-1280-after.png) | The busy dark gradient, service status and countdown gave way to one quiet two-path staff surface. Scan in the app and use your PIN read as tasks. The current clock action and full keypad remain reachable without scrolling. No new rules, manager tooling still protected. |
| Staff kiosk, 390px QR-only outage | [Before](visual/wave-04/kiosk-390-code-unavailable-before.png), [After](visual/wave-04/kiosk-390-code-unavailable-after.png) | The screen says what works: use an existing staff PIN or try a new code. An all-method outage instead asks staff to see a manager. Queued receipt wording is permitted only once local saving is acknowledged. |
| Manager attendance, 390px dark | [Before](visual/wave-04/web-attendance-390-dark-before.png), [After](visual/wave-04/web-attendance-390-dark-after.png) | Missing clock-out is visible apart from ready-to-review hours. Sydney dates and AEDT match the underlying timeline, not the Brisbane browser timezone. Review refresh does not resubmit the previous approval. |
| Web worker dated offers, 390px dark | [Before](visual/wave-04/web-offers-390-dark-before.png), [After](visual/wave-04/web-offers-390-dark-after.png) | Exact date, including overnight end, comes before choosing. “Accept this date” is not a booking confirmation. A missing date gets a real read-only refresh; authorized setup gets the direct step. Stacked shared mobile navigation and two shared Browse accessibility findings remain open, not silently excluded from the whole product. |
| Expo worker decline, 320 CSS px | [Before — component/browser](visual/wave-04/expo-decline-320-rnw-before.png), [After — component/browser](visual/wave-04/expo-decline-320-rnw-after.png) | The dated confirmation describes the addressed offer and does not tell the worker a confirmed shift is released. Legacy whole-offer wording preserves its own scope. Explicit stale links never act on a sibling offer. |

The kiosk pair prioritises legibility and fewer competing surfaces rather than another dark-themed card stack. Retain manager receipts and approvals in context: staff do not need to understand sync mechanics to clock in. Agent and lead inspected actual output. Matching source, real bridge/hardware/device proofs and release duties remain individually identified.

## Checkpoint and test evidence

Integrated source `f36915eb02e5c5c968a0d43c7d6f30721cc8dda4`, tree `53f755db8695e962f63a6b151afb54e36229dfec`. Vite build/app TypeScript, kiosk TypeScript and the combined 111 attendance/kiosk Node tests passed on the identical Web product source. After following both Web and Expo boards together, outdated test harness imports for segment/board helpers were updated to the actual existing production helpers without weakening assertions. The combined targeted offer cohort passed 57/57 and the Web Explorer cohort 7/7. Separate lane evidence: kiosk-specific build/53 mounted/5 browser journeys; authority-limited attendance 54 mounted, 2 matching after visuals plus 3 synthetic browser routes; Web exact-offer 4 focused browser routes; actual Expo component/browser and full Expo typecheck in that lane. Duplicate tests across reports must not be added together.

This is not installed Android/iOS, signed Windows, hardware or provider acceptance. Staff and manager scripts used synthetic users and safe local routes. No branch, gate or provider changes to Phase 3 PR #287.
