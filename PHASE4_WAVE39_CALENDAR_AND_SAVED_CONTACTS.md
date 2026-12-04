# Wave 39 · Calendar work-note assignees and saved QR contacts

**Exact combined source** `37068bc0ff37f5398ffca75d0fdfda18167ecc4b` / tree `017616770b6fe90379b8ea861b8e812d99cbdc40`, checkpoint 191. [Combined local checks](visual/wave-39/PHASE4_WAVE39_INTEGRATED_CHECKS.txt).

## Web · Delegated Calendar work note

When the pharmacy staff directory cannot be verified, Create Work Note no longer presents a false “No staff found.” One authorized same-site **Retry staff** action preserves the typed title, details, date, notification and recurrence. Verified empty keeps the existing option to intentionally leave a non-General note unassigned; outdated staff selections need explicit local removal. Existing General-note eligibility, server authorization and save behavior are retained. Exact Web test source `1c3f9c7492effd11c10be982b90bbd68b4013cf2`, production behavior independently visually reviewed at `9f8a74172a6248219b6b0c952320bd7ae2eb54f7`. 24 local Chromium (21 directly scoped and three adjacent), matched 390/1440 light/dark, eight scoped axe checks, Vite and TS. The same-site revoke/regrant fixture checked late stale responses. Baseline delegated cross-site picker instability is separate and remains open. No changing site/permission policy or live notes.

[Exact Web matched evidence and replay](visual/wave-39/web-calendar-assignees/PHASE4_WAVE39_DELEGATED_CALENDAR_ASSIGNEES.md).

## Expo · Saved QR contacts

Checking, authoritative empty and incomplete device/account reads no longer look the same. Users can retry read-only, and safe returned Open actions stay available. During device storage outage, Remove and Sync are paused to prevent a misleading write-result sequence. The existing eligible first-load protected invite migration is preserved; explicit Retry does not repeat it. Exact Expo source `3f97178bdd2deb1d927543eb272c39f92dc69987`; independent rendered GO on the preceding markup-identical exact test state `e6a16047`. Exact final rerun: 62 focused, TS, 15 actual RNW states per width at 320/390 and four scoped axe checks. No visible tokens, real contacts, device hardware/AT or actual navigation claim.

[Exact Expo matched evidence and replay](visual/wave-39/expo-saved-contacts/PHASE4_WAVE39_EXPO_SAVED_QR_CONTACTS_READ.md).

No live operation, hosted acceptance, deployment, merge or Phase 3 change.
