# Wave 39 | Saved QR contacts: honest read status

## Product change
The former Expo route showed “No saved QR contacts yet” while account reads were still pending, and showed exactly the same empty state when the account read failed. An OS storage failure also left a false empty alongside an error with no read recovery.

- Pending first read says the list is being checked. The empty copy is reserved for a completed account and device read with no saved contacts, not network/device outage or incomplete legacy metadata.
- Account and device sources report completeness independently. During account outage, legitimate on-device contacts are still available and explicitly labeled; a previously synced cache is not reported as current sync. A successful account read remains authoritative for bookmarks removed elsewhere. If one device source fails, trustworthy contacts from the other source can still appear, but device-dependent Remove and Sync are gated both in the controls and at the operation boundary. Open remains available for genuinely returned records after reads settle.
- There is one scoped read-only Retry, by keyboard or press. It cannot repeat the request while pending, launch QR scanning, write a bookmark/change/purge, or call an invitation service. Keyboard focus stays on a failed retry and moves to the original list heading after success if the user stayed on that control. Live statuses and entry data follow the current committed account/session only; a late read cannot restore the previous account's contacts.
- Existing first-load private compatibility runs once per mounted account scope, only when both storage sources can be read. Its existing SecureStore-first verification/migration and expiry checks are preserved; valid protected invitations and plaintext-to-protected migration still work. For Retry, only already-protected and unexpired invitations can appear. If failed initialization left older unverified invitation metadata, the screen explains that it cannot display it and points to the original invitation or existing Scan action, without showing the token or claiming a complete empty. The ordinary array-returning explicit save/remove dependencies and protected storage authority remain in place. No new permission or background sync.

Used the existing design-system surface and violet controls, Expo/Vercel scoped reads and re-entry guidance, Impeccable status differentiation and the senior package evidence process. The normal healthy cards were not redesigned.

## Rendered evidence
Actual `/share/saved` route, product RNW/Paper/theme, parse/merge and label code, paired 320×900 and 390×900 light captures in `before/` and `after/`. Fixed clock, synthetic signed-in pharmacist, fabricated public organisation URLs. Auth, transport, SecureStore/AsyncStorage and external navigation are fixture boundaries. The paired `pending`, `cloud-failure`, and `device-failure` frames show why the prior falsely empty list was misleading; healthy/true empty controls are `healthy-reentry` and `confirmed-empty`. Likewise `local-only` distinguishes last-known device contact from current account sync; `device-failure-partial` retains public records and visibly pauses only device-dependent changes. I visually opened the matched 320px cloud failure pair, the 390px retained-local state and the 320px partial-device state. The recovered healthy presentation and independent state differences are measured in `image-parity.txt`.

Candidate real-browser runs covered 15 captured states per width, including repeated failure, read-only keyboard retry, late old response arriving after account generation changed, live replacement for a new account, stale synced cache dropped after authoritative empty, and disabled mutation controls. There were no unintended writes/navigation, external requests, page errors or horizontal overflow. Four scoped axe scans had no violations. In a separate deliberately fabricated legacy scenario initialized within the same fixture, logs prove a single mocked expiry check, protected write before plaintext purge, and no further such calls during Retry. Token-bearing fixture states are deliberately not captured in images or DOM logs. No actual phone storage, camera, provider, invitation, or external contact was accessed. This is not installed-device, camera, external opener, native assistive-technology or production acceptance.

## Exact validation and recreation
62 focused storage/QR/scope/auth contracts passed; isolated Expo TypeScript exited 0. Exact source and trees are in `source.txt`:
```
node --test frontend_mobile/features/share/*.test.mjs frontend_mobile/scripts/{saved-contact-sync,auth-startup,gm01-auth-clients,public-worker-qr}.test.cjs
```
The base-to-tip full binary patch was independently applied to a clean temporary baseline Git index and produced the exact tested tree (see `recovery-validation.txt`). To rerun rendered proof, extract `fixture.tar.gz` into separate scratch directories and use each populated exact checkout:
```
CT_BASELINE=1 CT_PRODUCT=/path/to/baseline CT_EVIDENCE=/absolute/output/before bash ./run.sh
CT_PRODUCT=/path/to/candidate CT_EVIDENCE=/absolute/output/after CT_AXE=/absolute/axe-core/axe.min.js bash ./run.sh
```
Set `CT_PORT` or `CT_CHROMIUM` when the fixture defaults are unavailable.
