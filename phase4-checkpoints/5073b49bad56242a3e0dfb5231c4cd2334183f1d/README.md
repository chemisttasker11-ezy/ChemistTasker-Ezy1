# Phase 4 W209: finish Web sign-out from the profile menu

Source `5073b49bad56242a3e0dfb5231c4cd2334183f1d`, tree `5008a6e5e9627627ecbff77b04c5c08c7aeeb9f3`, based on `939174816c6860cf4253a4294ff4add470b6ca58` (tree `4bf1950dbc2b92cc5a631c12fc6e9a32065af4cc`).
The patch was independently replayed in a scratch index and matched the expected tree.

On the prior candidate, the dashboard profile-menu action returned both tabs to login, but the local backend did not receive sign-out and Chromium still had its refresh cookie. The dedicated logout route passed as a control. The fix routes the profile-menu action through that existing page before clearing the protected dashboard's state. There is no styling, permission, backend or route-inventory change.

With local production Next/Vite builds, real disposable Django, and a seeded owner in two open Chromium tabs, a short diagnostic and the checked-in regression both passed. Sign-out reached the backend (HTTP 200), the browser's session cookie cleared, both tabs showed login, and opening the protected page again stayed signed out. The other tab retained the protected destination. This covers the normal online desktop-owner case only. Offline retry, other roles, browser/OS diversity, real WebSocket delivery, deployment topology and installed devices are not signed off by this check.

The exact Android, iPhone and kiosk device boundaries are unchanged. No merge, external test, deployment or additional scoped route count.
