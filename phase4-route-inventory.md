# Phase 4 page-by-page inventory baseline

Source: `b5f60ecd6f40321664bee0034b1d6320019b4546`. This is a read-only static census, not an acceptance checklist signed off. `route-inventory.csv` is a filterable list; `route-inventory.json` adds by-journey counts, exclusions and adjacent J14 routes. `inventory.cjs` regenerates both with the existing Vite TypeScript install. The default is pinned, so concurrent product edits do not change the result.

| Surface | URL patterns | Classification | Conservative exact-route evidence imported |
|---|---:|---|---|
| Vite installed-as-Web/browser app | 193 | 183 page records; 10 redirects | 17 Chromium, 176 inventory-only |
| Next website/public and scoped surface | 48 | 47 pages; 1 redirect | 3 Chromium, 45 inventory-only |
| Expo router | 304 | 168 local implementations; 134 forwarding/render wrappers; 2 direct redirects | 7 mounted, 297 inventory-only |
| Windows kiosk/Tauri | 1 | Standalone `/kiosk.html`; not the Vite `/kiosk` route | 1 inventory-only |
| Total | 546 | Distinct per surface; URL overlap and shared renderer variants are not additional screen designs | 20 Chromium patterns, 7 mounted patterns, 519 inventory-only |

J14 additionally lists four decision-specific Django OTP Admin surfaces (three scoped synthetic HTTP proofs, one inventory-only export). That is an adjacent sample, not a census of Django's generic/generated admin, and it is not the pharmacy administrator frontend role.

- Exact source route declarations vs intended audiences: Web guard labels are the visible wrapper expressions (not full server-side authorisation); Expo prefixes identify a likely persona, not who is actually admitted; public URLs can still render link-token, membership or signed-in variants. A dynamic path's evidence is one concrete instance, not its other values. Aliases preserve entry context and are not awarded a visual pass just because another path shares a renderer.
- System/wildcard Not Found, error/loading, Expo layouts/deep-link system plumbing, and Next route handlers are not navigable product patterns in these counts. See JSON `excluded`. Embedded modals, filter tabs, transitions and alternate server states are not separate routes; they still need page-by-page and journey evidence.
- The cited tests are a deliberately conservative **exact-path subset** of existing evidence, not suite totals. `inventory-only` means no exact route proof was assigned here; it does not assert no historical tests exist. Prior `checkpoint-019/checkpoint-019.md` records 27 scoped Chromium journeys + broader mounted and backend cohorts. An exact Chromium pattern identifies a local synthetic fixture; mounted is not an installed app; no new visual screenshots, real provider interactions, or installed evidence were recorded by this inventory.
- Installed runner readiness: Linux cloud shell. Java exists and portable Maestro 2.11.0 was unpacked previously (the existing version-only evidence is `../maestro-version.txt`); no on-PATH ADB, emulator, sdkmanager, Xcode/xcrun, Cargo or Docker. No standard Android SDK or `/dev/kvm` found. No enrolled device, macOS/Xcode runner or signed Windows test proved. No runner, app, external tool or API was launched for this check. The native lane may produce mounted/browser substitutions, which must remain labeled as such.

## Highest-impact remaining evidence, not defect claims
1. J06/J07 integrated roster and attendance on real supported runtimes: owner and Roster Manager handle another pharmacy/week, pending/accepted cover, leave and a publishing correction; kiosk PIN/QR pairing, offline restart/retry/conflict and receipt disposition, then manager review; distinguish Android, iOS, Tauri Windows and Web.
2. J03/J04/J05/J09 paired owner–worker journey with deep link return, multi-date proof, changed scope, booking/receipt recovery, cancellation/support and final settlement. Baseline synthetic slices do not cover the combined real-device and sandbox-provider journey.
3. J01/J02/J13 different account, role and organisation/workspace switching across invitations, employment/settings and gated account recovery; exact expanded/expired/lost-authority states, then correct selected site/role after Back or cold-start.
4. J08/J11/J12 role-aware handoff coverage: invoice detail/PDF/download and failed retry; ordinary listing/exchange/access review and its explicit scope boundary; chat/settings/push/calendar handling on native, including OS denial and removal; avoid real transactions during polish.
5. J14/J15 evidence expansion: reviewer/admin pagination, safe recovery and accessibility in the browser, legal/role choices and public entry paths beyond the tested 390px fixtures, laptop/desktop/night appearance, scoped axe, and return navigation. Static classifications are not visual sign-off.
