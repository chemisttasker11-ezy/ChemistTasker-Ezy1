# Phase 4 W232: staff PIN access in the Web attendance queue

Source `0dce89cb812a8df5df39624fdb7b5183ed54290f`, tree `24843389978f23d1cd781db8c679c6ffa00c37a7`; parent `64c3a1531423eba5081b541dc0a38dee57d48a0e`, tree `d8cdbc113399a74903d2492b783ef8fff2522837`. The recovery patch replays to the exact candidate.

Web now uses the same store-specific kiosk authority rule as Expo. Roster-only managers keep the attendance queue, evidence review and timesheet link; the unrelated staff PIN panel no longer shows them a misleading connection error. If the backend denies a formerly authorized PIN read, the Web panel closes without a useless retry. A real connection failure remains retryable. The backend permissions and Expo, Public and kiosk source did not change.

Web TypeScript, a production Vite build, 26 mounted component tests and one production-build Chromium case with real isolated Django passed. The browser case proved roster-only managers made no staff PIN request, overnight recovery still worked, an outside site manager could not read the timesheet, and a pharmacy owner could still open the staff PIN panel. No staging, deploy, merge, installed-device test or change to route totals.
