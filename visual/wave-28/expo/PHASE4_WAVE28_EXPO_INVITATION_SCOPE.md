# Phase 4 Wave 28: Expo invitation decisions during a partial refresh

Exact route: `/admin-invitations`, real Expo route and React Native Paper components through RNW/Chromium using synthetic account and transport. This is not installed native evidence. See [source pins](source.txt) and [before](before/checks.jsonl) / [after](after/checks.jsonl) state receipts.

The membership read can succeed while the admin invitation read is unavailable. Before, the linked pending card offered ordinary **Accept** and **Reject**, without the admin invitation consequences visible. The companion read wasn't known to be empty; it had failed. The route now keeps membership facts visible, withholds unresolved decisions and offers the existing read-only **Retry** with human wording. Successful empty companion data still allows ordinary responses. A confirmed linked invitation still presents the separate, explicit admin decision. No endpoint, account role, invite authority or business-write logic changed.

| Rendered state | 320 px | 390 px |
| --- | --- | --- |
| Healthy linked invitation | [Before](before/healthy-320.png) · [After](after/healthy-320.png) | [Before](before/healthy-390.png) · [After](after/healthy-390.png) |
| Initial partial failure | [Before](before/degraded-320.png) · [After](after/degraded-320.png) | [Before](before/degraded-390.png) · [After](after/degraded-390.png) |
| Same-account refresh fails after healthy load | [Before](before/last-good-held-320.png) · [After](after/last-good-held-320.png) | [Before](before/last-good-held-390.png) · [After](after/last-good-held-390.png) |
| Keyboard Retry succeeds | [Before](before/recovered-320.png) · [After](after/recovered-320.png) | [Before](before/recovered-390.png) · [After](after/recovered-390.png) |

Both healthy frames are byte-identical after explicitly loading fonts. In the candidate degraded render, both staff and admin decisions are unavailable, the existing Pending badge and readable membership facts stay, and the state message points to the existing Retry. Existing notice styling, card, brand colors and typography remain. Keyboard Enter on Retry re-reads precisely the two endpoints without writes. Empty admin results, unrelated accepted membership facts, the exact encoded application-entry path from an expired token, and an in-flight old account response after switching accounts were tested separately. The prior account's rows and controls do not appear while the new account loads, and the late response cannot overwrite the new view. The expired token activates only navigation to the existing application entry in the fixture; no application is submitted.

- 8 baseline checks and 16 exact candidate Chromium checks at 320/390, two scoped axe scans with zero violations and no document-width overflow. Zero writes, browser-page errors or external requests.
- [Expo TypeScript](typecheck.txt) and [31 adjacent membership, routing and consent tests](adjacent.log) passed.
- Actual screenshots reviewed visually. No installed-device, screen-reader, real authentication, consent or navigation-provider claim. The fixture uses synthetic account, navigation and mutation sinks to keep the probe read-only.

[Replay fixture](fixture.tar.gz): after unpacking in an evidence directory, set CT_WORKSPACE_ROOT and CT_BASE_ROOT/CT_CANDIDATE to the exact worktrees, and CT_FONTS to a local directory with the repository's existing visual harness fonts. Set CT_PLAYWRIGHT to the Playwright package, CT_AXE to axe.min.js and CT_CHROMIUM if Chromium is not at /tmp/chromium. Link fixture/node_modules to existing Expo dependencies. Run `bash fixture/run.sh`. The script serves locally and blocks non-fixture browser traffic. It does not install, deploy, open a production service or exercise a real invitation decision.
