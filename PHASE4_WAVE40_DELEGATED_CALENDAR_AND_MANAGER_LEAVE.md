# Wave 40 · Delegated Calendar switch and Expo manager leave queue

Exact combined source `13a178b9ca40ed162fba54d53c31f7767fedba00` / tree `9d0a2d1ecca9fbabaf96d18d3d60fdc718726203`, restore checkpoint 196. [Combined local checks](visual/wave-40/PHASE4_WAVE40_INTEGRATED_CHECKS.txt).

## Web · Change delegated pharmacies without mixing the two calendars

The in-page selector used to alternate the delegated route's pharmacy query and briefly paint the selected pharmacy's calendar under the old address. Both sites were authorized synthetic fixtures; this evidence does not imply unauthorized access. The active delegated assignment now owns display and reads. Selecting another currently eligible assignment changes its pathname, pharmacy and validated date together, drops the previous site's note ID, and preserves non-today dates. Exact standalone `8e9c504c5782a4c658732ca9711c03fb81d627f7`: 20 Chromium cases, including 13 scoped and seven neighboring; production build and TypeScript passed. Independent scoped renders and request/frame logs covered 390/1440 light/dark, Back, late old reads, eligible picker options and the healthy Owner control. The distinct Owner-only non-today date query behavior remains a separate baseline issue, not fixed or accepted here.

[Actual Web renders, receipts, replay and boundaries](visual/wave-40/web-calendar-switch/PHASE4_WAVE40_DELEGATED_CALENDAR_SWITCH.md).

## Expo · Do not portray a partly loaded manager leave queue as empty

Counts, empty state and decision actions require the original pair of current authorized reads to succeed. During recoverable failure the current filter stays and one read-only action retries the same scope; denial and scope changes hide old data. A known decision conflict visibly disables stale actions until current data returns and never replays a decision. This last control was checked in a separate mounted mock, not pictured in RNW. Exact standalone `24f8a2a5f4114fc1ab19c84bf3008252a8b14279`: 102 focused and TypeScript; actual 320/390 RNW 13 cases per width and scoped axe. Independent actual healthy and true empty screenshots were pixel-identical; no live approving, rejecting, writes, installed build or provider call.

[Actual Expo renders, fixtures and replay](visual/wave-40/expo-manager-leave/PHASE4_WAVE40_EXPO_MANAGER_LEAVE_PAIRED_READ.md).

No hosted workflow, deployment, live data or Phase 3 changes.
