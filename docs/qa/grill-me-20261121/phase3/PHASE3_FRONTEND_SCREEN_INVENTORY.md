# Phase 3 frontend screen inventory

Source baseline: `3b33d6a6`. Counts include aliases, redirects, layouts and error modules; they are not unique screens or rendered acceptance.

| Surface | Canonical source | Initial census |
|---|---|---|
| Vite | `frontend_web/src/main.tsx`, App and navigation | 191 path declarations, 21 index declarations |
| Next | `frontend_web/landing_next/app` | 49 page modules, including the dashboard session handoff |
| Expo | `frontend_mobile/app`, role layouts | 315 JS/TS modules, including 10 layouts and one not-found module. Inspect Android and iOS separately. |
| Windows kiosk | `frontend_web/src/kiosk/main.tsx`, Tauri and `run_kiosk.bat` | Distinct Windows entry. The browser kiosk path is not Windows installed evidence. |

The five internal Expo Hub routes (owner, admin, organisation, pharmacist, other staff) use the shared HubScreen. The production fetch wrapper returns a mapped object even for empty valid data, or rejects to the recoverable error branch. The legacy Coming soon literal exists but no normal fetch reaches it. Do not remove it as an observed installed defect. Public Explore Hub routes deliberately open the public Next browser handoff. Independent frontend review reran ten handoff component controls. Installed behavior remains open.

All 16 requested skills are readable as repository-tracked instructions (design/taste/brand under .agents; Impeccable, Expo, React Native and ponytail under .claude). They are not standalone entries in this cloud runtime's registered skills. For the invoice recovery correction, loaded the tracked Expo overview, data-fetching, native UI, Expo UI and design-system guidance and ponytail/review; reuse the existing component and theme instead of introducing a second stack.

For each normalized route and reachable dialog record role, entry, backend capability, actions, parity, defects and evidence. Test loading, empty, populated, no results, slow, offline, request error, permission denial, expiry/recovery, field validation and success separately where applicable. Raw route counts and fixture/test presence do not establish visual, accessibility or runtime sign-off.
