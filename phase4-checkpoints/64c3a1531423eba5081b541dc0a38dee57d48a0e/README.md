# Phase 4 W224: worker leave uses the pharmacy clock

Source `64c3a1531423eba5081b541dc0a38dee57d48a0e`, tree `d8cdbc113399a74903d2492b783ef8fff2522837`; parent `1b19cf9d1a588185c997eb0afc69febb50d59b92`, tree `9b759cc734e698a22643d69c1a89ea1a521eb59c`. The recovery patch replays to the exact candidate.

Web and Expo now send the entered local calendar fields rather than interpreting them in the device timezone. Django resolves the active membership’s pharmacy timezone, refuses a skipped or repeated hour and missing timezone, and stores canonical instants. Legacy offset-based clients are still supported. The Web request list now renders persisted times in the pharmacy timezone. Expo asks the worker to choose dates rather than pre-filling a day from the phone clock; errors display next to the preserved draft on both platforms.

- One local production Chromium journey with real isolated Django/SQLite proved a Perth worker entering 11 am–1 pm leave for Melbourne gets the intended AEDT hours in both worker and manager views after approval and reload. A spring-forward gap was refused inline with the draft intact.
- Seven separate Vite browser fixture checks passed. 26 local PostgreSQL leave checks passed including divergent zones, both DST edges, invalid time inputs, existing offset-based clients and the nearby staffing/pay treatments.
- Expo typecheck and 1,677 local script cases passed. The focused native host harness verified the dates actually go through the new request shape and a failed request preserves the draft. This is not an installed-phone pass.

The W221 signed APK predates this Expo changeset. It can only serve as an earlier smoke candidate and does not prove this fix. No stage deployment, production action, phone install, payroll activity or change in route totals.
