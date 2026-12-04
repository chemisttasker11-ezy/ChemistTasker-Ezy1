# Wave 27 kiosk manager sync recovery

Baseline: `a2cffa4825e593a58ecba34ada8a28a47015fa79`, tree `3e1855a136c3c0c73824a5c39f4e9c65e0eb8119`. Runtime change `39d64111a0df4633a62b3b051b50dc90363d02ba`; final test and runtime source `7ca932a92414dc256f721deadd3b40ced0600634`, tree `ef7644823820ba5906806aa9d571219413eb3e88`.

The manager now reads “Attendance upload couldn’t be confirmed. Check the connection, then try Sync Now again.” The kiosk keeps the same protected dialog, palette, warnings, actions and remembered queue count. It neither says that attendance made it to ChemistTasker nor asks the manager to re-enter it. The control is the same existing Sync Now action. The bridge, permissions, queue, receipt interpretation and disconnect rule did not change.

| Synthetic state rendered in Chromium | 1280 × 800 | 390 × 960 |
|---|---|---|
| Before: transport exception with technical details | [Render](before-unconfirmed-1280.png) | [Render](before-unconfirmed-390.png) |
| After: plain error directs manager to the next step | [Render](after-unconfirmed-1280.png) | [Render](after-unconfirmed-390.png) |
| After: separate actual application receipt UI with confirmed synthetic response | [Render](after-confirmed-1280.png) | [Render](after-confirmed-390.png) |

Matched synthetic terminals and API boundaries, Brisbane time fixed to 4 pm, same locale, viewport, data, dark kiosk styling, reduced-motion and manager authorization. The before and after changed alerts were opened and visually inspected at both sizes; alert wraps normally without exposing the overflowing raw error text, with the existing visual hierarchy and visible safety cues intact.

## Proof and limits

- Both exact baseline runs reached manager settings, rendered the raw error and failed the new humane-copy assertion. Both exact candidate browser widths passed. Five adjacent current kiosk UI tests passed (browser QR fallback, desktop revoked gate, desktop keypad + breaks, expired QR, and queued staff capture receipts). The two new cases and five adjacent cases all use the actual production Vite kiosk front end.
- Both new runs verify wrong PIN does not expose Sync Now, no outgoing requests leave the local static fixture, failed sync not falsely presented as success/loss, two queued events and disabled disconnect retained, one explicit subsequent sync, loading button disabled, receipt and confirmed empty queue before disconnect enables, zero disconnect invocations, no horizontal dialog overflow, and return focus to the opener after Escape from focused Cancel. The changed error is exposed as a role=alert. This is not a full accessibility/sign-in/OS check. No focus behavior was changed; implicit focus landing while a focused button becomes disabled is a separate follow-up, not certified here.
- Web kiosk production build, Kiosk TypeScript, and 43 mounted kiosk checks passed. Bundle build reports an existing size warning, not a new feature or installed-package check. Source after the runtime build only adds/updates tests.
- Reproduce against local production Vite kiosk via `VITE_KIOSK_BUILD=1 VITE_API_URL=http://127.0.0.1:8000/api/v1 vite build`, the local Vite preview port and `PLAYWRIGHT_KIOSK_ENTRY=/kiosk.html`. Run `frontend_web/e2e/frontend-kiosk-presentation.spec.mjs` with Chromium and the two labelled tests in that file at 1280 and 390. The dedicated synthetic bridge never calls a real service; device and PIN are fixtures. Key tests join the existing kiosk presentation suite.
- No installed or signed Windows, Linux Tauri runtime, live connectivity, actual attendance changes, or deployment verified. The protected manager issue is closed for this browser-proxy scenario only.
