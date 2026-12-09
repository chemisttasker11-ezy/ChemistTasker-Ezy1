# Phase 4 W247: staff invitation consent on Web and Expo

Source `5284271d7151d9f854c9ec6aee442bf4d3be7907`, tree `f8e0488eec2bf223f4d7e4a88e698698977d5ee6`. Patch base: exact W245 tree `294e7faf145e654a70a1b8ad165608d18234d175`, original source `d336092c779a8a2ec07552f489094879acbd917f`. The local parent `fbf246f4a456661ad0b6171e73604d1968aedfeb` is a content-equivalent recovery commit, not the original Git object. The patch independently replays from that exact base tree.

The two staff invitation dialogs explain the conditional staff-account change once, before any address is entered. Copy does not depend on the outcome of the protected account-directory lookup. Existing role-mismatch handling, server authorization, recipient consent and the field-sharing boundary are unchanged.

One local Chromium journey at 390 px passed using the Vite and Next development apps and actual Django with disposable SQLite. The same invitation ID goes from the owner’s pending list to a cancelled consent prompt, one explicit successful acceptance and the owner’s authorized contact and CV readback. The owner’s response does not contain the recipient's consent token. An independent read confirmed one active Assistant membership, one accepted receipt and the carried synthetic CV. The browser did not open the file.

Vite and Expo TypeScript, a production Vite build, three mounted Vite recipient regressions, and Mobile's installed-dependency check passed. 14 maintained SQLite invitation tests passed; one PostgreSQL-only row-lock test was skipped on SQLite. This is not an installed Expo or integrated-candidate run. No real mail, customer data, staging, merge, deployment or route-count change.
