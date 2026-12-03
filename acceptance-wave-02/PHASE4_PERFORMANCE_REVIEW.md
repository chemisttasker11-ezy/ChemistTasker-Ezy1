# Performance review — working record

Kiosk geometry is measured with a fixed synthetic clock, a fixed pharmacy and the same viewport:
- At 390×960 after a QR failure, the QR heading moved from y481 to y131 and staff ID from y1094 to y526.
- At 390×960 with a working QR, staff ID moved from y1322 to y803.
- At 1280×800 desktop mode using a mocked Tauri bridge, staff ID moved from y401 to y214 and the keypad and confirm fit fully.

This is a measured reduction in scrolling, not network, CPU, boot or frame-rate evidence. The smaller roster overview likewise exposes planner actions in the first phone viewport. No new runtime package was added in the focused edits. The Vite bundle still reports large chunks; size warnings are not a measured regression. Next run matched cold/warm profiles for dashboard route transitions, dense roster, search, long list scrolling and provider-dependent states on authorized representative runtimes. Retain source, server, throttling profile, 3 or more trials and median/tail values, including requests, LCP/CLS/INP where applicable.
