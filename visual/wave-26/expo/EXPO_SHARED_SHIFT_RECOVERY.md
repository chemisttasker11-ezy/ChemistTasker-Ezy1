# Expo shared-shift link recovery

Wave 26 scoped actual Expo route render and interaction proof. Baseline product `be45bac5d558a6ae3c8b79af195a611c5cd65176`; Expo change `e4cad72dd63103af18625b4742cda0e75c4585dd`. Isolated tested candidate (Expo plus shared read guidance) `30c6bf4d254621a500a1dd98d36027e3923d5d51`, tree `5c283d9cd4caf53e4ce2f73842a4ed4eb37df178`. See [source receipts](after/source.txt) and [verification cases](after/checks.jsonl).

The actual Expo Router link entry previously widened every failure into both an unavailable message and a retry, even when retrying cannot work. Now the text describes the user's next step without showing status codes or exposing shift details:
- Only an explicitly coded anonymous forbidden response offers **Sign in** when auth has settled, without implying that sign-in grants access. Existing token return path and separate referral code, event ID and shift ID remain untouched.
- Incomplete, invalid, expired, and otherwise denied links offer **Browse available shifts** instead of a futile retry. Missing token does not request the API.
- A temporary server or connection failure offers **Try again**, visibly distinct from a terminal response. Activation performs exactly one more read of the same link.
- Existing router handoff and readiness policy are unchanged. The shared helper interprets server responses only and does not grant access.

## Actual RNW paired evidence

| Synthetic anonymous state | 320 CSS px | 390 CSS px |
|---|---|---|
| Healthy | [Before](before/healthy-320.png) · [After](after/healthy-320.png) | [Before](before/healthy-390.png) · [After](after/healthy-390.png) |
| Restricted, explicit sign-in required | [Before](before/restricted-320.png) · [After](after/restricted-320.png) | [Before](before/restricted-390.png) · [After](after/restricted-390.png) |
| Expired or unavailable | [Before](before/expired-320.png) · [After](after/expired-320.png) | [Before](before/expired-390.png) · [After](after/expired-390.png) |
| Temporary read failure | [Before](before/temporary-320.png) · [After](after/temporary-320.png) | [Before](before/temporary-390.png) · [After](after/temporary-390.png) |

The healthy images are byte-identical at both matched sizes. The link page has no photo in this fixture; its branded ink, existing summary, and typography remain intact. On the sign-in render, the original red alert icon and branded button remain, while removing the extra action makes the next step unambiguous. The existing error card and content layout remain; only the available state actions, their priority, and copy change. No board screen or shared styling was altered.

Proof: eight matched original screenshots reproduced the futile Retry on restricted and expired states; twenty candidate journeys exercised 10 cases each at 320 and 390 CSS pixels. Six scoped axe WCAG scans found zero tested-rule violations. Enter activates sign-in, retry or browse; browser geometry shows no horizontal overflow, all fixture requests local. Role routing: nine existing [route and handoff checks](route-contracts.log) passed; [Core and Expo type checks](typecheck-summary.txt) passed. An RNW fixture mounts the actual Expo route, summary and shared design components with synthetic transport/auth/router and native-motion adapters. It does not validate OS deep-link registration, actual device installation, screen readers, live authentication or provider operations. No network writes/real records.

[Fixture archive](fixture.tar.gz) contains runner and browser cases. Extract into an evidence folder, set `CT_WORKSPACE_ROOT`, `CT_BASE_ROOT`, `CT_CANDIDATE`, and if needed `CT_KIT`, `CT_PLAYWRIGHT`, `CT_CHROMIUM`, `CT_AXE_JS` and `CT_FIXTURE_FONTS`. Run `bash run.sh before after` with existing project dependencies, browser, and normal Inter and Outfit web fonts. The fixture uses the candidate's actual shared classifier and transport error class; no simulated response can grant a role.
