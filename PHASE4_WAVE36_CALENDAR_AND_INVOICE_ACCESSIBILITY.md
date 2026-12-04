# Wave 36 · A usable availability calendar and predictable invoice focus

**Exact combined source** `f47cdaa51454f6ef2bf51bff047399c31c854976`, tree `1b8076f24340921c96af7a22bb826c7b810d631f`, recoverable via checkpoint 177. [Combined local verification](visual/wave-36/PHASE4_WAVE36_INTEGRATED_CHECKS.txt). Distinct from W35's documented source and separately controlled Phase 3. No installed, live or release acceptance.

## Web · Worker availability mini-calendar

Opened matched actual screenshots at 320, 390 and 1440. The original white-on-white dark toolbar and low-contrast selectable days are replaced by the dashboard's canonical navy, readable dates and clear arrows. The existing violet selected date is unchanged at **9.21:1**, with outlined saved dates and separate green recurring preview. Dark active-date text now **15.96:1** from 1.81, dark arrows **8.41:1** from around 1, light adjacent-month dates **5.30:1** from 2.05 and dark adjacent **9.03:1** from 1.22. Light violet ordinary date ink is unchanged. Keyboard Enter and Space toggle the date once; pointer drag, date/week semantics, 42-day geometry and business authority remain unchanged.

Independent visual and interaction GO at standalone Web `ba5fa348c3cf6c9c66584fe6fbe387466ce8ca3c` on exactly this component. Local production Vite and TS passed; six baseline and six candidate Chromium journeys, four scoped W35 regressions and six scoped axe scans; manually measured incomplete contrast groups. Separate neighboring dark **Pick specific dates** mode-control contrast still needs work (~1.54:1); this is not full-page WCAG certification.

[Actual dark and light paired portfolio, raw images and replay](visual/wave-36/web-availability-calendar/PHASE4_WAVE36_AVAILABILITY_MINI_CALENDAR.md).

## Expo · Owner received invoices

After the independent W35 review, the follow-up distinguishes scope loading from empty and removes search when access is denied. Natural Tab reaches Reload, which remains stable through pending and repeat failure, and doesn't allow a duplicate read while pending. Recovery focuses the refreshed heading or denial heading only if the user stayed on Reload; voluntary focus movement is respected. No old scope records, writes or payment behaviour introduced. Healthy and rotation-ready samples were pixel-identical before and after at 320 and 390.

Independent GO on exact RNW standalone runtime `05dfc5691f3f4ea4c065b6cdb9b58b369b2f5474` and test-inclusive `bc40ea37b24ead1b1c9ba54e80ddc4b27aca58ff`; locally rendered 9 cases at each width and scoped axe checks passed, plus 111 focused contracts / isolated Expo TS. The browser proves active element and DOM semantics; installed Android/iOS, real screen-reader speech and hardware keyboard remain unverified.

[Rendered evidence, focus cases and replay](visual/wave-36/expo-invoice-focus/PHASE4_WAVE36_EXPO_RECEIVED_INVOICE_ACCESSIBILITY.md).

No deployment, live provider, hosted workflow, public-board visual change or Phase 3 update.
