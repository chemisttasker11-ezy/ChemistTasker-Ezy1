# Wave 30 — protected kiosk terminal settings

Exact before: `a7e30e3bdc34ae84add3f92a11dfa786c6da0c93` / `68407c6b3541310b0aeded156bfbac2690d6a7b7`. Exact after: `b6f0ca31156cb5bae1f499ddbb549dc5525961b3` / `f87c5cf22ed80be669d2fc6f1e7d431f1bc6e8a0`.

## What changed, and why

The original generic slate window repeated the same queued-attendance warning in more than one block. On the phone it put three cramped controls in one row, including a wrapped Sync Now label. The new dark navy dialog uses the existing kiosk teal accents and a distinct **ChemistTasker · Manager tools** heading. A single queue panel puts the actual count and the disconnect condition together. It gives the safe **Sync Now** action the strongest visual prominence without converting the destructive action to a primary button. The real receipt or error is a distinct, outlined notice. The device area keeps the pharmacy name, re-pair requirement when applicable, and what Disconnect actually does. No new diagnostics were added. At phone widths, the two standard actions share a row and Disconnect sits on its own row.

The queue status is not the last receipt: a zero queue is not called a successful upload. Failed or still-running syncs do not report acceptance or permit early disconnect. If a separate settings error follows a prior receipt, both messages remain available. The desktop PIN challenge, blocked/available actions, receipt logic, existing event and provider paths, and browser-local removal semantics are not changed. No staff screen styling or logic was modified.

## Actual matched product renders

Same fixed Brisbane clock, pharmacy name, locale, viewport, appearance and paired-terminal fixture. Figures are actual Vite production-preview Chromium renders via a synthetic bridge. Full views, not concept art; no masking.

| State | 320×850 | 390×960 | 1280×800 |
| --- | --- | --- | --- |
| Two waiting before first sync | [Before](before/manager-sync-queued-320.png) · [After](after/manager-sync-queued-320.png) | [Before](before/manager-sync-queued-390.png) · [After](after/manager-sync-queued-390.png) | [Before](before/manager-sync-queued-1280.png) · [After](after/manager-sync-queued-1280.png) |
| Upload not confirmed; disconnect remains blocked | [Before](before/manager-sync-unconfirmed-320.png) · [After](after/manager-sync-unconfirmed-320.png) | [Before](before/manager-sync-unconfirmed-390.png) · [After](after/manager-sync-unconfirmed-390.png) | [Before](before/manager-sync-unconfirmed-1280.png) · [After](after/manager-sync-unconfirmed-1280.png) |
| Confirmed receipt; latest queue empty | [Before](before/manager-sync-confirmed-320.png) · [After](after/manager-sync-confirmed-320.png) | [Before](before/manager-sync-confirmed-390.png) · [After](after/manager-sync-confirmed-390.png) | [Before](before/manager-sync-confirmed-1280.png) · [After](after/manager-sync-confirmed-1280.png) |
| Browser-local removal, no desktop controls | [Before](before/browser-kiosk-settings-320.png) · [After](after/browser-kiosk-settings-320.png) | — | — |
| Staff ready control, pixel-identical | — | — | [Before](before/kiosk-staff-ready-1280.png) · [After](after/kiosk-staff-ready-1280.png) |

## Verified scope

- Nine exact candidate Chromium cases passed. Manager scenarios at 320/390/1280 exercised invalid and valid PIN, first unconfirmed upload, retained count, disabled Disconnect while queued and busy, and a second explicit sync with acknowledged zero queue. The operation audit was exactly two mocked sync invocations, zero disconnects and zero external requests per manager fixture.
- At all three tested widths: accessible dialog name, 44px minimum hit areas, confirmed-state button order by Tab/Shift+Tab, visible un-clipped controls, no horizontal overflow, and Escape from Cancel restores focus to the opener. Confirmed-state scoped axe found no violations on the candidate at all three widths; exact baseline reached the same screenshot states, then hit the existing contrast rule at each width. The two baseline adjacent controls passed.
- Browser-only fixture kept Remove Browser Kiosk separate from desktop Disconnect/Sync Now, and Escape preserved its synthetic local token. Its expected initial rotating-QR POST was intercepted in the fixture; no real requests or removal.
- The 1280×800 staff-ready screen is byte-identical: SHA-256 `097f5821806615a263510fd64155d72a4065fd2f25497943836cb08e5b96bdac`. The ready test also exercises the PIN keypad/break controls; QR fallback, revoked terminal, expiry and receipt tests remain green.
- Kiosk production build, Kiosk TypeScript and 89 mounted checks passed. Mounted receipt tests now assert the polite queue status separately from the actual alert and confirm review, rejection, already-received, incomplete and empty receipt text stays honest. Existing Vite bundle-size warning remains.
- This is scoped synthetic browser and mounted evidence, not installed Windows/Tauri hardware, live attendance, persistent offline recovery, full assistive-technology or provider acceptance. No hosted workflow was run by this lane.

Reproduce with the kiosk-only Vite production build (`VITE_KIOSK_BUILD=1`, a loopback API), serving its `/kiosk.html` via a localhost preview. Set `PLAYWRIGHT_KIOSK_ENTRY=/kiosk.html` and `CT_KIOSK_AXE_JS` to the local axe-core script. Run matching cases from `frontend_web/e2e/frontend-kiosk-presentation.spec.mjs`. The synthetic Tauri/QR handlers intercept all modeled traffic. On the single-process Chromium runner, run each case in a separate worker invocation.
