# Phase 3 first-wave functional, authority and platform evidence

This is an initial acceptance ledger, cross-referenced with the screen inventory, defect register and trial manifest. Not a full parity or permission verdict.

| Journey | Verified evidence | Open evidence |
|---|---|---|
| Anonymous pharmacy and competing offers | Source traces distinguish accepted-unpaid, confirmed paid/trial and legacy reservation. Baseline PostgreSQL suites ran. | Exact successor, sandbox payments and UI state across account/app switches. |
| Fee, subscription, trial and FT/PT | Source exact cents, rate guards, charge lifecycle and existing failure/concurrency tests. | Real sandbox provider and retry/recovery, production activation not covered. |
| Provisioning and organisation | Public-posting proprietor gate and optional regional escalation sources and baseline PostgreSQL tests. | Complete scoped roles matrix, incoming/outgoing effective authority, registration verification, permission loss in session. |
| Payroll optional and leave | Baseline PostgreSQL standalone leave, approval/concurrency and payroll-off controls; source shows worker invoicing separation. | Actual roster, attendance and export with both payroll configurations, rendered checks across roles. |
| Accepted-shift invoice | Mobile component controls for retry, preserved draft, successful empty and revision behavior. Baseline Android artifact confirms the initial raw error. | Installed retry, Android emulator transport, PDF/share acceptance; physical devices separate. |
| Marketplace | Local regression reproduced and corrected cross-listing retry semantics. Baseline hosted Chromium included marketplace buyer/seller scenarios. | Full seeded successor browser, supported client parity, concurrent buyer competition, restricted-market flags remain unchanged. |
| Notifications and calendar | Preserved M14; 28 focused current backend calendar controls passed against SQLite, plus baseline PostgreSQL coverage. | Rendered day scope, native permission/projection, actual sandbox push and outbox delivery; no production notifications. |
| Hub | Expo route and fetch-path inspection; 10 local browser handoff contract controls on baseline. | Installed team Hub and public browser handoff, including denied, slow, empty, restored and revoked states. |
| Kiosk | Source has separate Windows/Tauri entry. Existing browser acceptance not equivalent. | Installed Windows and physical PIN/QR, peripherals, offline queues and reconnect reconciliation. |

No full screen state matrix, physical device, provider, isolated staging or pilot acceptance is claimed. Source and tests alone do not settle role/UI parity.

### Seeded availability reload evidence (2 December 2026)

On exact `4d5fb7a` the [seeded browser job](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46820866137/job/143253945591) passed nine journeys. Within the failing availability case, the date-off write and acknowledgement succeeded. The trace shows the test selected a GET initiated by the previous page, then lost its body on reload; persistence after that reload remained unverified. The test now consumes only a main-frame GET initiated after reload commit, preserving the same HTTP status, dates/IDs, nonreplacement, reminders and removal assertions. An isolated genuine Chromium control delayed four old-document GETs across reload and in all four cases read only the new document's result. That control validates test synchronization, not the full seeded product journey. The exact new hosted seeded run is still required.

### Kiosk offline sync feedback

A mounted kiosk test verifies the PIN-to-Settings upload action and distinct receipt outcomes, including mixed and zero-pending responses. Review or rejection no longer reads as attendance applied. Backend and bridge semantics are unchanged. Physical Windows acceptance still needs an offline capture and restart while authorised, reconnect, one canonical attendance sequence, and separate confirmation of the manager's review outcome.

### Read-only booking outcomes

Bookings and expired offers now have their own History section in eligible Web and Expo contexts. Worker History requires the deliberate account-wide context (Web’s bare Platform route exposes an explicit action). Manager and delegated admin views use current authorized site scope; a stale response is discarded after account or site changes. Existing cancel/no-show case authorization still controls details; outcome cards are not invoices or worked shifts. Owner decision GM15-37 remains partial where there is no documented original-site evidence or no existing account-wide History entry for a worker. Pending payment is not treated as expired by a client clock. Installed and complete seeded browser acceptance remain open.

On `565b89e`, a synthetic 390px Chromium owner History run held the first exact-site response while rendering loading, returned 503 and retried in the same site. It then held and failed the older-results request without removing the existing row, and retried the same opaque cursor successfully. Raw backend text was not displayed, and no business write was issued. This covers one rendered scope and recovery path; it does not establish installed, real API, or every role/state acceptance.

### Ordinary Marketplace re-verification and personal calendar

A composed disposable PostgreSQL test moves an already-reviewed fictional pharmacy through the ordinary profile endpoint. It pauses new ordinary listings and enquiries while both existing parties retain the agreed pickup, reservation and message history, and can complete their existing exchange. This adds evidence for the current policy, not a new commercial or restricted-category rule. It is an API/transaction check, not the rendered re-verification journey or a provider test.

Personal calendar Web and Expo warnings describe the number of scheduled work periods and explain that the person's schedule has not changed. A single roster shift can have multiple recorded work periods. Counts, privacy and booking state are unchanged. Focused synthetic Chromium checks covered the actual desktop and 390px availability panel, including conversion from UTC through Sydney daylight-saving time, and failure/retry without showing another account's result. Native-provider permissions and physical-device behaviour remain separate.

GM19-Q12 interim correction: opening an existing Talent pitch with no published time slots no longer fills it from the worker's current availability on Vite, signed-in Next or Expo. Previously a text-only edit could also pick up calendar dates; the rendered 390px Vite regression and mounted Expo controls distinguish existing empty dates, intentionally authored dates, and the unchanged new-pitch defaults. The optional explicit refresh, import marker and review policy remain open. This is not automatic calendar synchronisation.
