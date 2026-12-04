# W50: Verify this kiosk before offering setup or attendance

**Route:** standalone Vite/Tauri frontend `/kiosk.html` (J07), rendered in Chromium with a synthetic local Tauri bridge. Not the already-covered W2 staff QR/PIN, W27 manager sync or W30 Manager Tools presentation. No signed/installed Windows was used.

## Observed baseline and correction

On exact W49 at 390×960 and 1280×800, while the first native kiosk status promise was pending the app already exposed an editable pairing code and the setup QR; when status threw, it showed the same setup and the synthetic internal store error, without a check-status action. A successfully confirmed unpaired terminal uses that same setup, so the operator could mistake an unknown or previously connected terminal for a fresh unit. The baseline status was neither a pairing result nor proof of no existing installation.

W50 shows a clear status check on startup, then either normal verified setup (explicit unpaired), normal verified staff view (explicit paired), or a plain unavailable state and one **Check terminal status** action. No setup QR/PIN, staff attendance, or manager action is available in the startup uncertainty state. A stale browser token cannot stand in for native status or start an early QR request. The same existing local bridge status is used on explicit Retry; a ref fences same-tick repeated presses and late completions after unmount. A malformed non-boolean state does not open setup. No timing or attendance model, browser kiosk behavior, setup form, protected Manager Tools, paired staff view, bridge wire contract, or Rust code was changed. A normal confirmed native disconnect still leads to the existing setup and an invalid outcome does not appear authoritatively unpaired.

The real native status command can perform its existing local housekeeping internally. No new bridge operation is introduced or directly tested on Windows. The new test cases block actual network and all mocked operations other than kiosk status and the staff UI's normal synthetic QR lookup after positive pairing. No actual setup, PIN, pairing, sync, disconnection, or clock event was performed.

## Exact source and proof
- Baseline `1189f811433d66ef5ccff751284d57d6514f5a9c`, tree `0a258634a0e93c0c731ccfb1cecd601c790c07f6`; candidate `70c511b613b3159edddfe9112370408dc4e89afb`, tree `f983c34d02279e1bb34af24ef30eaf1cf6504f5a`.
- `WAVE50_FINAL.patch` SHA256 `1aad2c4c7259747bcad907cf8e9f6f0c2897f54d85643f8bfb46ed7f7a84c5e9`, exact alternate-index replay against W49, clean isolated local checkout. Only `KioskPage.tsx`, adjacent mounted suite and new browser test changed.
- Exact kiosk Vite build, kiosk TypeScript, 91 mounted/adjacent checks, 6 scoped built Chromium tests, and 9 prior built kiosk presentation regressions passed. Four healthy baseline/candidate renders of verified paired/unpaired at terminal and phone sizes are byte-identical. 6 scoped axe scans of the pending/unavailable/focused status card passed; 14 candidate frame receipts show no horizontal overflow, no non-static network, and no page errors.
- New 390px browser case holds status and recovers to verified unpaired setup; 1280px holds status and recovers to verified paired staff UI. In both, Boot and Retry Pending have no old browser site, staff QR or PIN, setup fields, manager controls, or extra status call. Retry is keyboard navigable and uses a steady 2px focus ring (no animated focus pulse), and focus moves to the status region while checking. Only after positive pairing does the existing staff activity resolve the normal mocked QR plus a status/time-zone read. The duplicate click and late resolve/reject cleanup assertions use mounted synthetic deferred status promises.

This is focused browser and mounted evidence only. No live provider, installed device, clipboard/network resilience, native DB recovery, full navigation, screen-reader operator evaluation, staging, GitHub workflow, or release sign-off is claimed.

Independent source and actual 390/1280 review: the unknown state no longer resembles an actionable installation screen. It presents one obvious status check and plain escalation guidance. This packet includes only the status/focus views, without QR/setup imagery or underlying bridge receipts.

[390px unavailable](visual/wave-50/startup-unavailable-390.png) · [1280px keyboard focus](visual/wave-50/startup-keyboard-1280.png) · [exact source checkpoint](checkpoint-217.md).
