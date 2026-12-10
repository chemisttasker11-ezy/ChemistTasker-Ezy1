# ChemistTasker — Figma Build Manifest: DASHBOARD + MOBILE

- **File scope:** Dashboard + Mobile Figma file only. Vite dashboard (`frontend_web/src`, sleekTheme) + Expo mobile app (`frontend_mobile`, `constants/tokens.ts` + `theme.ts`). The public/marketing surface (Next.js) lives in the separate Public file — see §7 appendix.
- **Source head:** PR #281 head `3b33d6a6154ca0e4a10f70ac6431d2f306fec53c`, repo `chemisttasker11-ezy/ChemistTasker-Ezy1`. Read-only via GitHub `get_file_contents` (ref `3b33d6a6`).
- **Base inventory:** `~/workspace/chemisttasker-code-inventory.md` (main head `1f00f6b4`, 21 Nov 2026). Every entry below was re-checked against the #281 head; the delta is §0.
- **How to read an entry:** `route` → `source file` → one-line purpose → key components/copy → **web-only / mobile-only / both**. "Both" means the same screen exists in Vite and in Expo (usually one design, two implementations — build once, note platform deltas). A route that only redirects is marked `redirect` and is not a screen.
- **Screen counts:** web dashboard **62 design-unique screens** (from 191 Vite route entries) + mobile **111 entries** = **173 screens in this file**. Counts are entry counts in this manifest — every entry is numbered (W1–W62, M1–M111) so the total is auditable.

## Brand decisions — READ FIRST (decided 2026-12-01, supersedes the inventory's "open" status)

Eslam decided all three on 2026-12-01: **(1) fonts Inter + Outfit** (what the code uses); **(2) tokens = logo-pixel values `#021F4C / #421CAD / #CD06BA / #01C2D9 / #028DE0`**; **(3) look = Set A navy** (replaces the dashboard purple). **Build the Figma library to the decided values.**

⚠️ **Known divergence:** the code at #281 still carries the old canonical tokens — `shared-core/src/constants/brandIdentity.ts` is byte-identical to main head (687 bytes: navy `#06214A`, violet `#5222B8`, magenta `#D600C8`, cyan `#00BDD2`, blue `#008DDB`), `frontend_mobile/constants/tokens.ts` is size-identical (8,440 bytes, same values verified in file), and `frontend_web/src/theme/sleekTheme.tsx` is 21,210 bytes (vs 21,212 at main — no material change). Do **not** copy code hex values into Figma blindly: use the decided logo-pixel values, and log the code↔Figma token gap for the wire-back step. Persona accents in code (owner/admin navy, pharmacist violet, otherStaff magenta, explorer cyan, organization blue) still apply as the mapping — re-point them at the decided values.

## §0 — What changed between main (`1f00f6b4`) and #281 head (`3b33d6a6`)

- **Vite router** (`frontend_web/src/main.tsx`): **176 → 191 route entries; 75 → 94 distinct relative path strings.**
- **New web screens (all verified in `main.tsx` + source files):** `/dashboard/ratings` (ReceivedRatingsPage), `/dashboard/shift-reviews` (ShiftCompletionReviewsPage), `/dashboard/team-cover` (TeamCoverPage), `/dashboard/offer-requirements/:id` (OfferRequirements), `/dashboard/booking-cancellations` + `/:caseId` (BookingCancellationsPage), `/dashboard/booking-cancellation-referral` (ReplacementReferralPage), `/dashboard/booking-cancellation-invoice` (CancellationInvoicePage, 1,618 bytes), `/dashboard/alerts` + `/alerts/settings` (AlertsPage, 9,601 bytes), `/dashboard/workforce/leave-balances` (LeaveAdministrationPage), `/kiosk-link` + `/attendance-pin` (KioskNoticeCode, pairing vs PIN kinds), per-role shift-center pages (`OwnerShiftCenterPage` / `OrganizationShiftCenterPage` / `AdminShiftCenterPage`, all exported from `pages/dashboard/shiftCenter/ShiftCenterPage.tsx`).
- **New mobile routes (verified by directory listing):** `app/booking-cancellations/` (index, `[caseId]`, referral), `app/offer-requirements/[id].tsx`, `app/team-cover.tsx`, `app/alert-settings.tsx`, `app/personal-calendar.tsx`, `app/ratings.tsx`, `app/shift-reviews.tsx`, `app/offline-changes.tsx`, `app/access-denied.tsx`, `app/manager/roster/` (13 files), `app/workforce/` (leave-balances, leave-requests, award-preview, payroll-configuration, payroll-export, work-settings, employment-engagements), `app/profile/ratings/`, `app/setup/owner/`, `app/explore/*`, `app/marketplace/ethical/*`, `app/finance/*`.
- **Stubs resolved (inventory is out of date here):** `roles/owner/OwnerPillsPage.tsx` (48-byte stub) **no longer exists** — pills is now the real `roles/shared/pills/PillsScreen.tsx` (19,094 bytes). `app/notifications.tsx` is now a real wrapper over `features/notifications/NotificationsScreen.tsx` (26,274 bytes) — not a stub. `app/admin-invitations.tsx` (336 bytes) is a thin wrapper over the real `roles/shared/ManageMembershipsScreen.tsx` (19,390 bytes).
- **Post Shift wizard (re-verified, §3.5):** canonical steps are **Details → Skills → Who sees it (Visibility) → Dates (Timetable, locum/casual only) → Pay**, plus a conditional **Review** step only when a preview renderer is supplied. **5 steps, not 6.** Mobile has the same 5 step components in `roles/shared/shifts/` (`PostShiftDetailsStep`, `PostShiftSkillsStep`, `PostShiftVisibilityStep`, `PostShiftTimetableStep`, `PostShiftPayRateStep`) behind `PostShiftScreen.tsx` (104,964 bytes).
- **Unchanged:** `brandIdentity.ts` (byte-identical), mobile `tokens.ts` (8,440 bytes, key values re-verified), `theme.ts` persona palettes, all `ShellTabBar` / layout tab definitions (§2), `PostShiftForm.tsx` structure (43,110 bytes; step order changed slightly — Visibility now 3rd, before Timetable — see §3.5).

## §1 — Design tokens (source of truth per platform)

| Token set | File | Values the builder needs |
|---|---|---|
| Web (Vite) | `frontend_web/src/theme/sleekTheme.tsx` | Primary violet scale 50 `#F8F5FE` → 900 `#210B4E` (600 `#5222B8`); secondary magenta `#C000B4` for text (brand `#D600C8` is 4.47:1 on white — do not use for text); info `#0369A1`, success `#117A50`, warning `#A15C07`, error `#C9364A`; light page `#F7F9FC`, surface `#fff`, text `#06123A` / `#5E6B8D`, border `#E5ECF7`; dark page `#08111F`, surface `#101A2D`, text `#EAF1FF` / `#A9B8D3`. Body Inter, display Outfit. |
| Mobile | `frontend_mobile/constants/tokens.ts` + `constants/theme.ts` | Fonts Outfit Medium/SemiBold (display), Inter Regular/Medium/SemiBold (body); spacing xxs 2 → 3xl 32; radius sheet 24, card 20, banner 20, nested 14, control 12, tileSm 9, pill 999; touch min 48 Android / 44 iOS; brand gradient `['#061B54', '#361E82', '#60146D']` 145°; light `brandNavy #06214A, primary #5222B8, primaryPressed #40168F, primarySoft #EFE7FF, secondary #C000B4, pageBg #F7F9FC, border #E5ECF7, textPrimary #06123A, textSecondary #3D4766`; dark `primary #AA81E9, pageBg #08111F, textPrimary #EAF1FF, textSecondary #A9B8D3`. Persona palettes in `theme.ts` (`personaPalettes`: owner/pharmacist/otherStaff/explorer/organization/admin, each accent/soft/textAA). Type scale displayLarge 36/40 −0.9 → headlineMedium 24/28, all Outfit 500. |
| Roster colours (separate system, do not mix with brand) | `shared-core/src/constants/colors.ts` | PHARMACIST `#1976d2`, ASSISTANT `#2e7d32`, INTERN `#ed6c02`, TECHNICIAN `#9c27b0`, OPEN_SHIFT `#66bb6a`, SWAP_PENDING `#ffa726`, SWAP_APPROVED `#81c784`, LEAVE_PENDING `#78909c`, LEAVE_APPROVED `#d32f2f`, DEFAULT `#757575`. |
| Shared components to build once | web `frontend_web/src/components/ui/` + `frontend_web/shared/`; mobile `frontend_mobile/components/ui/` | Button (primary/secondary/ghost/danger, 44–48 px), TextField, BottomSheet/Dialog, SectionCard, Pill/Chip, SegmentTabs, PageHeader, SkillGlyph (lucide skill icons, violet/cyan/magenta/blue tones), VerificationBadges, ProgressStepper, MetricStrip/StatList, ConfirmDialog, InitialsAvatar, IconTile. **No shared Input/Select/Dropdown/Modal/Card exists in code** — define from MUI (web) / Paper + native picker (mobile) patterns. |

## §2 — Shells and navigation (build these first)

### Web dashboard shell
- `frontend_web/src/layouts/DashboardShell.tsx` + `DashboardSideNav.tsx` (24,916 bytes) + `DashboardTopShell.tsx` + `TopBarActions.tsx` (48,883 bytes). One shell per role wrapper: `ownerDashboard.tsx`, `pharmacistDashboard.tsx`, `adminDashboard.tsx`, `otherStaffDashboard.tsx`, `explorerDashboard.tsx`, `OrganizationDashboardWrapper.tsx`, `HubDashboardWrapper.tsx`, `SharedDashboardWrapper.tsx` (the shared cross-role pages in §3.1). Side nav carries the role's sections; top bar carries search/actions/notifications/avatar.

### Mobile shell — VERIFIED against code
- `frontend_mobile/components/shell/PersonaShell.tsx` + `ShellTabBar.tsx` + `ShellHeader.tsx` + `MoreScreen.tsx` + `WorkspaceSwitch.tsx` + `ShellContext.tsx`. Tab bar: max 5 tabs, Lucide icons (1.75 stroke, 2 when active), active tab in a violet pill; hero tab (where present) is a 56 pt brand circle raised above a 68 pt bar (60 pt without hero); re-pressing the current tab does nothing; routes outside every tab keep More lit. Header has bell (unread badge via `getAlerts()`) + avatar. More is a grouped menu (`MoreGroup`: title + tone + items; account group above Sign out).

**Per-role tab lists — verified in each `app/<role>/_layout.tsx` and `useWorkerShell.ts`:**

| Persona | Tabs (left → right) | Notes |
|---|---|---|
| Owner | Home / Shifts / **Post shift (hero)** / Chat / More | `app/owner/_layout.tsx` L288–293. Hero = raised circle, `Plus` icon. |
| Admin | Home / Shifts / **Post shift (hero)** / Chat / More | `app/admin/_layout.tsx` L112–128. Shifts + Post shift **gated on `canManageRoster`** (`MANAGE_ROSTER` capability for the pharmacy); without it the bar drops to Home / Chat / More and the hero renders as a plain tab. Stack mode (not tabs mode) — every push is a fresh screen instance. |
| Organisation | Home / Shifts / **Pharmacies (hero)** / Chat / More | `app/organization/_layout.tsx` L229–236. Hero is Pharmacies, not Post shift (owner decision D7: pharmacy admins post the shifts; Post shift sits in More). Shifts gated on `can.roster`, Pharmacies on `can.pharmacies`, Chat on `can.comms` — tabs can drop out per capability. |
| Pharmacist / Other staff (worker) | Home / Shifts / **Invoices-or-Roster (tab 3)** / Chat / More | `components/shell/useWorkerShell.ts` L57–64. **No hero.** Tab 3 is `Invoices` when the worker can invoice, else `Roster`; the other one moves to More. Chat matches `messages/` routes. |
| Explorer | Home / Shifts / Talent / Chat / More | `app/explorer/_layout.tsx` L65–69. **No hero. Own layout** (`app/explorer/_layout.tsx`, not `useWorkerShell`). Home icon is `Compass`; Talent icon is `Sparkles`. |

## §3 — WEB DASHBOARD SCREENS (Vite, `frontend_web/src/`)

### §3.1 Shared cross-role screens (under `/dashboard/*`, all roles can reach them via `SharedDashboardWrapper`)

| # | Screen | Route | Source file | Purpose (one line) | Platform |
|---|---|---|---|---|---|
| W1 | Received ratings | `/dashboard/ratings` | `src/features/ratings/ReceivedRatingsPage.tsx` | Ratings the user has received, with worker block control. | web-only |
| W2 | Shift completion reviews | `/dashboard/shift-reviews` | `src/features/ratings/ShiftCompletionReviewsPage.tsx` | Review a completed shift (both sides) after it ends. | web-only |
| W3 | Team cover | `/dashboard/team-cover` | `src/features/workforce/TeamCoverPage.tsx` (→ `TeamCover.tsx`) | Review invitations and own staff terms for a pharmacy. | both (mobile M-team-cover, `app/team-cover.tsx`, ParityPage + TeamCover) |
| W4 | Offer requirements | `/dashboard/offer-requirements/:id` | `src/features/offers/OfferRequirements.tsx` | Requirements attached to a shift offer (accept/decline checklist). | both (mobile `app/offer-requirements/[id].tsx`) |
| W5 | My attendance (worker clock) | `/dashboard/attendance` | `src/pages/attendance/WorkerAttendancePage.tsx` | Clock in/out, view own attendance record. | both (mobile attendance hub M19) |
| W6 | Attendance reviews (manager) | `/dashboard/attendance/reviews` | `src/pages/attendance/ManagerAttendanceReviewPage.tsx` | Manager approves/rejects attendance records. | both (mobile `app/attendance/reviews/`) |
| W7 | Booking cancellations | `/dashboard/booking-cancellations` (+ `/:caseId`, same screen) | `src/features/cancellations/BookingCancellationsPage.tsx` | List + detail of cancelled bookings and their cases. Key: `CancellationCaseCard.tsx`. | both (mobile `app/booking-cancellations/`) |
| W8 | Replacement referral | `/dashboard/booking-cancellation-referral` | `src/features/cancellations/ReplacementReferralPage.tsx` | Refer a replacement worker for a cancelled booking. | both (mobile `app/booking-cancellations/referral.tsx`) |
| W9 | Cancellation invoice | `/dashboard/booking-cancellation-invoice` | `src/features/cancellations/CancellationInvoicePage.tsx` (1,618 bytes — thin page) | Invoice raised off a cancellation. | web-only (no mobile equivalent found — flag for builder to confirm) |
| W10 | Pills (rewards) | `/dashboard/rewards/pills` (+ `/dashboard/<owner\|organization\|admin>/pills`) | `src/pages/dashboard/sidebar/rewards/PillsPage.tsx` | Pill rewards balance and history. | both (mobile `roles/shared/pills/PillsScreen.tsx`, M111) |
| W11 | Alerts | `/dashboard/alerts` (+ `/alerts/settings`, same screen) | `src/pages/AlertsPage.tsx` (9,601 bytes) | Alert list + alert settings. | web-only — asymmetry: mobile `app/alert-settings.tsx` re-exports `NotificationsScreen`, not an alerts screen |
| W12 | Timesheets | `/dashboard/workforce/timesheets` | `src/features/workforce/TimesheetsPage.tsx` | Manager timesheet review/adjustment; detail drawer + correction requests. | both (mobile `app/workforce-timesheets.tsx` + `[id]`) |
| W13 | Leave balances / leave administration | `/dashboard/workforce/leave-balances` | `src/features/workforce/LeaveAdministrationPage.tsx` | Admin view of staff leave balances. | both (mobile `app/workforce/leave-balances.tsx`) |
| W14 | Manager leave | `/dashboard/workforce/leave` | `src/features/workforce/ManagerLeavePage.tsx` | Manager approves leave requests. | both (mobile `app/workforce/leave-requests.tsx`) |
| W15 | Workforce settings | `/dashboard/workforce/settings` | `src/features/workforce/WorkforceSettingsPage.tsx` | Payroll/workforce configuration for a pharmacy. | both (mobile `app/workforce-settings.tsx`) |
| W16 | My hours | `/dashboard/my-hours` | `src/features/workforce/MyHoursPage.tsx` | Worker's own hours history. | both (mobile `app/my-hours.tsx` + `my-hours/[id].tsx`) |
| W17 | My leave | `/dashboard/my-leave` | `src/features/workforce/MyLeavePage.tsx` | Worker's own leave requests + balances. | both (mobile `app/my-leave.tsx`) |
| W18 | Admin invitations / manage memberships | `/dashboard/admin-invitations` | `src/pages/dashboard/sidebar/ManageMembershipsPage.tsx` | Manage pharmacy memberships and invitations. | both (mobile `app/admin-invitations.tsx` → `ManageMembershipsScreen`) |
| W19 | Pharmacy hub | `/dashboard/pharmacy-hub` | `src/pages/dashboard/sidebar/hub/HubPage.tsx` (+ `HubFeed.tsx`, `HubPostCard.tsx`, `HubPollCard.tsx`, `HubSidebar.tsx`) | Community feed: posts, polls, comments for the pharmacy community. | both (mobile `roles/shared/hub/HubScreen.tsx`, M109) |
| W20 | Kiosk | `/kiosk` | `src/pages/attendance/KioskPage.tsx` (91,162 bytes — largest single screen; split into sections) | Shared tablet kiosk: PIN/clock-in attendance for a pharmacy. Tauri build (`kiosk.html` → `dist-kiosk`). | web-only (kiosk is a fixed tablet screen; mobile has PIN/link companions W21/W22) |
| W21 | Kiosk link (pairing code) | `/kiosk-link` | `src/pages/attendance/KioskNoticeCode.tsx` (`kind="pairing"`) | Pairing code to link the kiosk tablet. | both (mobile `app/kiosk-link.tsx`, 8,907 bytes) |
| W22 | Attendance PIN | `/attendance-pin` | `src/pages/attendance/KioskNoticeCode.tsx` (`kind="pin"`) | PIN entry for attendance clock-in. | both (mobile `app/attendance-pin.tsx`, 6,192 bytes) |
| W23 | Logout | `/dashboard/<role>/logout` (×6 routes, one screen) | `src/pages/dashboard/sidebar/LogoutPage.tsx` (473 bytes) | Terminal session operation — clears auth synchronously; not a workspace screen. | web-only (mobile sign-out lives in More → account) |
| W24 | Not found (404) | `*` | `src/pages/NotFoundPage.tsx` | Catch-all 404. | web-only (mobile has its own `app/+not-found.tsx`) |

### §3.2 Owner — `/dashboard/owner`

| # | Screen | Route | Source file | Purpose (one line) | Platform |
|---|---|---|---|---|---|
| W25 | Owner overview | `/dashboard/owner` (+ `overview`) | `src/pages/dashboard/sidebar/owner/OwnerOverviewContainer.tsx` | Owner home: metrics, recent activity, next shifts. | web-only |
| W26 | Owner onboarding (in-dashboard) | `/dashboard/owner/onboarding` | `src/pages/onboarding/OwnerOnboarding.tsx` (29,349 bytes) | Owner profile/business onboarding form. | web-only (mobile has its own 3-step onboarding, M82) |
| W27 | My pharmacies | `/dashboard/owner/manage-pharmacies` (+ index, `my-pharmacies`) | `src/pages/dashboard/sidebar/PharmacyPage.tsx` (101,071 bytes — split into sections) | List + manage the owner's pharmacies. | both (mobile M77) |
| W28 | My chain | `…/manage-pharmacies/my-chain` | `src/pages/dashboard/sidebar/ChainPage.tsx` | Chain-level view across the owner's pharmacies. | both (mobile M78) |
| W29 | Roster (owner/manager) | `…/manage-pharmacies/roster` | `src/pages/dashboard/sidebar/RosterOwnerPage.tsx` (55,656 bytes) | Build/publish the pharmacy roster; uses roster colours (§1). | both (mobile manager roster M36) |
| W30 | Post shift wizard | `/dashboard/owner/post-shift` | `src/pages/dashboard/sidebar/PostShiftPage.tsx` (host) → `frontend_web/shared/postShift/PostShiftForm.tsx` | Post a shift — see §3.5 for the 5 steps. | both (mobile M83) |
| W31 | Shift center | `/dashboard/owner/shift-center/:section` (`shift-center` redirects to `active`) | `src/pages/dashboard/shiftCenter/ShiftCenterPage.tsx` (`OwnerShiftCenterPage` export; + `ShiftBoardTabsPage.tsx`, `ShiftCentreParts.tsx`, `WorkerBookedShifts.tsx`) | Tabbed centre for the owner's shifts by status. | web-only (mobile has no shift-center; shifts live in the shared board M106 — flag the gap) |
| W32 | Invoice list | `/dashboard/owner/invoice` | `src/pages/dashboard/sidebar/Invoices/InvoiceManagePage.tsx` | Manage/list invoices. | both (mobile M110) |
| W33 | Invoice new | `…/invoice/new` | `src/pages/dashboard/sidebar/Invoices/InvoiceGeneratePage.tsx` | Generate a new invoice. | both (mobile M110) |
| W34 | Invoice detail | `…/invoice/:id` | `src/pages/dashboard/sidebar/Invoices/InvoiceDetailPage.tsx` (34,866 bytes) | Invoice detail, payment, reminders. | both (mobile M110) |
| W35 | Public shifts | `/dashboard/owner/shifts` (+ `public`) | `src/pages/dashboard/sidebar/PublicShiftsPage.tsx` (28,737 bytes) | Public shift board inside the dashboard. | both (mobile M106) |
| W36 | Community shifts | `…/shifts/community` | `src/pages/dashboard/sidebar/CommunityShiftsPage.tsx` | Community-only shifts. | both (mobile M106) |
| W37 | Active shifts (poster) | `…/shifts/active` | `src/pages/dashboard/sidebar/ActiveShiftsPage.tsx` | Owner's live/posted shifts + applicants. | both (mobile M106) |
| W38 | Confirmed shifts (poster) | `…/shifts/confirmed` | `src/pages/dashboard/sidebar/ConfirmedShiftsPage.tsx` | Owner's confirmed/booked shifts. | both (mobile M106) |
| W39 | History shifts (poster) | `…/shifts/history` | `src/pages/dashboard/sidebar/HistoryShiftsPage.tsx` | Owner's past shifts. | both (mobile M106) |
| W40 | Shift detail (poster) | `…/shifts/:id` | `src/pages/dashboard/sidebar/PosterShiftDetailPage.tsx` (629-byte wrapper over ActiveShiftsPage) | Poster view of one shift + applicants. | both (mobile M106) |
| W41 | Talent board | `/dashboard/owner/interests` | `src/pages/dashboard/sidebar/TalentBoard.tsx` → `TalentBoard/index.tsx` (46,172 bytes) | Browse worker availability/talent pitches; interests. | both (mobile M44/M106) |
| W42 | Learning materials | `/dashboard/owner/learning` | `src/pages/dashboard/sidebar/LearningMaterialsPage.tsx` | Learning content library. | both (mobile M101) |
| W43 | Chat | `/dashboard/owner/chat` | `src/pages/dashboard/sidebar/chat/ChatPage.tsx` (40,562 bytes; + `ChatSidebar.tsx`, `MessageComposer.tsx`, `MessageBubble.tsx`, `NewChatModal.tsx`) | Messaging: list, room, composer, new chat/group. | both (mobile M108) |
| W44 | Calendar | `/dashboard/owner/calendar` | `src/pages/dashboard/sidebar/PharmacyCalendarPage.tsx` (62,089 bytes; + `calendarViews.tsx`) | Pharmacy calendar (react-big-calendar). | both (mobile M107) |

Owner also reaches the shared screens W5, W6, W10, W19 (attendance, attendance reviews, pills, hub — hub via redirect to `/dashboard/pharmacy-hub`).

### §3.3 Organisation — `/dashboard/organization`
Reuses the owner designs for pharmacies/chain/roster, post-shift, shift-center, invoices, shifts, talent board, learning, chat, calendar (W27–W30, W32–W44) and shared W5/W6/W10/W19. New screens:

| # | Screen | Route | Source file | Purpose (one line) | Platform |
|---|---|---|---|---|---|
| W45 | Organisation overview | `/dashboard/organization` (+ `overview`) | `src/pages/dashboard/organization/OrganizationOverviewPage.tsx` | Org home: metrics across member pharmacies. | web-only |
| W46 | Invite staff | `/dashboard/organization/invite` | `src/pages/dashboard/organization/InviteStaffPage.tsx` (42,623 bytes) | Invite staff/admins into the organisation. | both (mobile M87) |

Org shift-center is `OrganizationShiftCenterPage` (same design as W31, different export). Org `manage-pharmacies` includes `attendance-reviews` (W6).

### §3.4 Admin — `/dashboard/admin/:pharmacyId`
Reuses W31-admin variant, W32–W34, W37–W40 (via thin wrappers `AdminActiveShiftsPage.tsx` 232 bytes, `AdminConfirmedShiftsPage.tsx` 244, `AdminHistoryShiftsPage.tsx` 236, `AdminPosterShiftDetailPage.tsx` 252, `AdminPostShiftPage.tsx` 220, `AdminRosterPage.tsx` 223 — wrappers only, same designs), W43, W44, shared W6/W10. New screens:

| # | Screen | Route | Source file | Purpose (one line) | Platform |
|---|---|---|---|---|---|
| W47 | Admin overview | `/dashboard/admin/:pharmacyId` (+ `overview`) | `src/pages/dashboard/admin/AdminOverview.tsx` | Admin home for one pharmacy. | web-only |
| W48 | Admin manage pharmacies | `…/manage-pharmacies` (+ `my-pharmacies`) | `src/pages/dashboard/admin/AdminManagePharmaciesPage.tsx` | Admin's pharmacy management (scoped to their pharmacies). | both (mobile M92) |

### §3.5 Pharmacist — `/dashboard/pharmacist` (worker set; other staff identical except W57)

| # | Screen | Route | Source file | Purpose (one line) | Platform |
|---|---|---|---|---|---|
| W49 | Staff overview | `/dashboard/pharmacist` (+ `overview`; same screen for otherstaff + explorer) | `src/pages/dashboard/sidebar/OverviewPageStaff.tsx` | Worker home: next shifts, hours, activity. | web-only |
| W50 | Pharmacist onboarding V2 | `/dashboard/pharmacist/onboarding` | `src/pages/onboarding/onboarding_pharmacist/PharmacistOnboardingV2Layout.tsx` | Multi-step pharmacist onboarding (profile, AHPRA, referees, skills, rates). | web-only (mobile M95 profile tabs are the equivalent surface) |
| W51 | My confirmed shifts | `…/shifts/confirmed` | `src/pages/dashboard/sidebar/MyConfirmedShiftsPage.tsx` | Worker's booked/confirmed shifts. | both (mobile M106 confirmed view) |
| W52 | My history shifts | `…/shifts/history` | `src/pages/dashboard/sidebar/MyHistoryShiftsPage.tsx` | Worker's past shifts. | both (mobile M106 history view) |
| W53 | Shift detail (worker) | `…/shifts/:id` | `src/pages/dashboard/sidebar/WorkerShiftDetailPage.tsx` | Worker view of one shift (apply/booked state). | both (mobile M106) |
| W54 | Roster (worker) | `…/shifts/roster` | `src/pages/dashboard/sidebar/RosterWorkerPage.tsx` | Worker's own roster view. | both (mobile M99) |
| W55 | Set availability | `/dashboard/pharmacist/availability` | `src/pages/dashboard/sidebar/SetAvailabilityPage.tsx` (35,259 bytes) | Publish availability (dates, radius map, review). | both (mobile M97, `SetAvailabilityScreen.tsx` 64,558 bytes) |
| W56 | Memberships | `/dashboard/pharmacist/memberships` | `src/pages/dashboard/sidebar/ManageMembershipsPage.tsx` | Worker's pharmacy memberships. | both (mobile M-memberships — shared `ManageMembershipsScreen`) |

Pharmacist also reaches W35/W36 (public/community shifts), W41 (talent board), W42, W43, W44, W5 (attendance), W19 (hub via redirect), W32–W34 (invoices).

### §3.6 Other staff — `/dashboard/otherstaff`
Identical worker set to §3.5 (W49, W51–W56, W35/W36, W41–W44, W5, W19, W32–W34) except:

| # | Screen | Route | Source file | Purpose (one line) | Platform |
|---|---|---|---|---|---|
| W57 | Other-staff onboarding V2 | `/dashboard/otherstaff/onboarding` | `src/pages/onboarding/onboarding_staff/OtherStaffOnboardingV2Layout.tsx` | Multi-step onboarding for assistants/techs/interns. | web-only — **no mobile otherstaff onboarding route was found** (`app/otherstaff/` has no onboarding file; `roles/otherstaff/` has none either). Flag: verify whether mobile reuses the pharmacist onboarding or skips it. |

### §3.7 Explorer — `/dashboard/explorer`
Reuses W49 (staff overview), W35 (public shifts), W53 (worker shift detail), W55 (availability), W41 (talent board), W43 (chat), W42 (learning), W44 (calendar), W56 (memberships). Explorer-specific:

| # | Screen | Route | Source file | Purpose (one line) | Platform |
|---|---|---|---|---|---|
| W58 | Explorer onboarding V2 | `/dashboard/explorer/onboarding` | `src/pages/onboarding/onboarding_explorer/ExplorerOnboardingV2Layout.tsx` | Explorer (pre-registration) onboarding. | web-only — no mobile explorer onboarding route found; mobile explorer onboarding is the profile tabs (M104). Flag. |

Explorer `shifts/community`, `shifts/confirmed`, `shifts/history` all render `ExplorerShiftBoardRedirect` — **redirects, not screens** (explorer cannot hold booked shifts, by design).

### §3.8 Post Shift wizard — detail (W30 / M83)
- **Web host:** `src/pages/dashboard/sidebar/PostShiftPage.tsx` (1,203 bytes) → `frontend_web/shared/postShift/PostShiftForm.tsx` (43,110 bytes) + `PostShiftWizardShell.tsx` (8,535 bytes).
- **Steps (VERIFIED at #281, `PostShiftForm.tsx` L480–487) — 5, not 6:**
  1. **Details** — `PostShiftDetailsStep.tsx` (9,389 bytes): pharmacy, role needed, employment type, description, vacancy count, workload tags, support on shift, must/nice-to-have, dedicated user.
  2. **Skills** — `PostShiftSkillsStep.tsx` (1,647 bytes; skill presets via `ShiftSkillPresetControls.tsx` / `SkillGlyph`).
  3. **Who sees it (Visibility)** — `PostShiftVisibilityStep.tsx` (12,514 bytes): visibility scope, anonymous posting, notify staff/favourites/chain, escalation region + dates.
  4. **Dates (Timetable)** — `PostShiftTimetableStep.tsx` (32,516 bytes; `useShiftTimetable.ts`): slots, recurring days, calendar picker, closed dates. **Only for locum/casual employment types** — hidden for FT/PT.
  5. **Pay** — `PostShiftPayStep.tsx` (12,833 bytes; `useShiftPricing.ts`): rate type, weekday/Sat/Sun/public-holiday/early/late rates, owner bonus, FT/PT pay mode, super, per-slot rates.
  - **Conditional 6th: Review** — a job-board-card preview of the draft (`renderPreview`, `ScanEye` icon) + fee preview (`PostShiftFeePreview.tsx`) + purchase panel (`PostingPurchasePanel.tsx`, `usePostingPurchase.ts`). It appears only where the host supplies `renderPreview`; the fee/purchase flow (`reviewPurchase`) applies to new FT/PT postings. **Do not build Review as a mandatory step — build it as the conditional preview/purchase step.**
  - Copy/components: progress stepper, draft recovery (`PrivatePostingDrafts.tsx`), description templates (`useShiftDescriptionTemplate.ts`), slot-rate rows, "Review purchase" submit label for paid postings.
- **Mobile:** `roles/shared/shifts/PostShiftScreen.tsx` (104,964 bytes) + the five step components in the same folder + `PostShiftProgress.tsx`, `PostingPurchasePanel.tsx`, `PostShiftFeePreview.tsx`. Same 5 steps; capture at 390 px.

### §3.9 Setup / referee (Vite-served, dashboard-adjacent)

| # | Screen | Route | Source file | Purpose (one line) | Platform |
|---|---|---|---|---|---|
| W59 | Owner setup — onboarding | `/setup/owner/onboarding` | `src/pages/setup/OwnerSetupOnboardingPage.tsx` | First-run owner setup: onboarding steps. | both (mobile M72) |
| W60 | Owner setup — pharmacies | `/setup/owner/pharmacies` | `src/pages/setup/OwnerSetupPharmaciesPage.tsx` | First-run owner setup: add pharmacies. | both (mobile M73) |
| W61 | Referee questionnaire | `/referee/questionnaire/:token` | `src/pages/onboarding/RefereeQuestionnairePage.tsx` | Token-gated referee questionnaire for a worker. | both (mobile `app/referee/questionnaire/[token].tsx`) |
| W62 | Referee reject | `/onboarding/referee-reject/:token` | `src/pages/onboarding/RefereeRejectPage.tsx` | Token-gated page when a referee declines. | both (mobile `app/onboarding/referee-reject/[token].tsx`) |

Note: `/onboarding/owner` renders `OwnerOnboarding` — the same screen as W26, not a separate entry. `/setup/owner/*` is distinct from `/onboarding/owner`.

**Web total: W1–W62 = 62 design-unique screens** (191 route entries; the 6 per-role `logout` routes collapse to W23; `shift-center` bare routes and `pharmacy-hub` role routes are redirects; explorer has 3 redirect stubs).

## §4 — MOBILE SCREENS (Expo, `frontend_mobile/`)

Routing is file-based under `frontend_mobile/app/`. Most `app/<role>/*.tsx` files are 47–80-byte one-line re-exports — the real screens live in `frontend_mobile/roles/` (188 `.tsx` files in the fetched listings; 161 with real code ≥300 bytes) and `frontend_mobile/features/`. **Count method:** 191 route `.tsx` files under `app/` in the fetched listings (132 of them <300-byte re-exports/redirects, 59 with real code in `app/`). Entries below are de-duplicated by real screen.

### §4.1 Shared top-level screens (no persona)

| # | Screen | Route | Source file | Purpose (one line) | Platform |
|---|---|---|---|---|---|
| M1 | Welcome / signed-out landing (+ boot) | `/` (index), `/welcome` | `app/index.tsx` (2,520 bytes; redirects signed-in users by role via `resolveInitialWorkspace`) + `app/welcome.tsx` (21,358 bytes) | Signed-out landing; signed-in users are routed to their workspace (owner setup check first for owners). | mobile-only |
| M2 | Login | `/login` | `app/login.tsx` (18,385 bytes) | Email/password login. | mobile-only (web login lives in the Public file) |
| M3 | Register | `/register` | `app/register.tsx` (28,972 bytes) | Registration incl. role picker (`ChooseAccountTypeCard`). | mobile-only |
| M4 | Forgot password | `/forgot-password` | `app/forgot-password.tsx` (2,252 bytes) | Request password reset. | mobile-only |
| M5 | Reset password | `/reset-password` | `app/reset-password.tsx` (5,511 bytes) | Set a new password. | mobile-only |
| M6 | Verify OTP | `/verify-otp` | `app/verify-otp.tsx` (9,356 bytes) | OTP verification. | mobile-only |
| M7 | Mobile verify | `/mobile-verify` | `app/mobile-verify.tsx` (15,275 bytes) | Mobile-number OTP verification. | mobile-only |
| M8 | Contact / help & support | `/contact` | `app/contact.tsx` (8,964 bytes) | Help & support contact form. | mobile-only |
| M9 | Notifications (+ alert settings) | `/notifications`, `/alert-settings` | `app/notifications.tsx` (327-byte wrapper) + `app/alert-settings.tsx` (72-byte re-export) → `features/notifications/NotificationsScreen.tsx` (26,274 bytes) | Notification inbox; marks read on focus; unread badge in shell header. **Not a stub** (inventory outdated). | mobile-only |
| M10 | Access denied | `/access-denied` | `app/access-denied.tsx` (1,913 bytes) | Shown when a route is capability-blocked. | mobile-only |
| M11 | Offline changes (saved changes) | `/offline-changes` | `app/offline-changes.tsx` (766 bytes; `features/nextShift/OfflineActionsPanel`) | Queued offline actions awaiting sync. | mobile-only |
| M12 | Personal calendar | `/personal-calendar` | `app/personal-calendar.tsx` (78-byte re-export) → `features/personalCalendar/PersonalCalendarScreen` | Worker's personal calendar. Target file contents not read — verify on build. | mobile-only |
| M13 | Next shifts | `/next-shifts` | `app/next-shifts.tsx` (10,778 bytes) | Upcoming shifts at a glance. | mobile-only |
| M14 | My roster | `/my-roster` | `app/my-roster.tsx` (26,844 bytes) | Worker's roster view (top-level entry; role rosters route here too). | mobile-only |
| M15 | My hours (+ detail) | `/my-hours`, `/my-hours/[id]` | `app/my-hours.tsx` (7,441 bytes) | Own hours + one timesheet detail. | both (web W16) |
| M16 | My leave | `/my-leave` | `app/my-leave.tsx` (12,605 bytes) | Own leave requests + balances. | both (web W17) |
| M17 | Attendance PIN | `/attendance-pin` | `app/attendance-pin.tsx` (6,192 bytes) | PIN entry for clock-in. | both (web W22) |
| M18 | Kiosk link (pairing) | `/kiosk-link` | `app/kiosk-link.tsx` (8,907 bytes; + `kiosk-link.test.mjs`) | Pairing code to link the kiosk tablet. | both (web W21) |
| M19 | Attendance hub | `/attendance`, `/attendance/clock`, `/attendance/published-roster`, `/attendance/kiosk-status`, `/attendance/location`, `/attendance/corrections/new`, `/attendance/exceptions/[id]`, `/attendance/reviews`, `/attendance/reviews/[id]`, `/attendance/reviews/[id]/decision` | `app/attendance/*` (thin re-exports) → `features/parity/attendance.tsx` (44,352 bytes) | Clock in/out, published roster, kiosk status, location check, corrections, exceptions, manager reviews + decisions. | both (web W5/W6) — mobile implementation is the parity screen; check parity before duplicating web designs |
| M20 | Ratings (my ratings) | `/ratings` | `app/ratings.tsx` (5,802 bytes) | Worker's own ratings. | mobile-only (web has received-ratings W1 — different audience; do not merge) |
| M21 | Shift reviews | `/shift-reviews` | `app/shift-reviews.tsx` (8,607 bytes) | Completion reviews list. | mobile-only (web W2 is the desktop counterpart — same flow, different layout) |
| M22 | Team cover | `/team-cover` | `app/team-cover.tsx` (759 bytes; `features/parity/ParityUI` + `features/workforce/TeamCover`) | Review invitations + own staff terms for a pharmacy (needs `pharmacy_id`). | both (web W3) |
| M23 | Offer requirements | `/offer-requirements/[id]` | `app/offer-requirements/[id].tsx` (753 bytes) | Requirements for one offer. | both (web W4) |
| M24 | Booking cancellations | `/booking-cancellations`, `/booking-cancellations/[caseId]`, `/booking-cancellations/referral` | `app/booking-cancellations/*` (78–79-byte re-exports) | Cancelled-booking cases + referral. | both (web W7/W8) |
| M25 | Admin invitations / manage memberships | `/admin-invitations` | `app/admin-invitations.tsx` (336-byte wrapper) → `roles/shared/ManageMembershipsScreen.tsx` | Manage memberships + invitations. | both (web W18) |
| M26 | App preferences | `/app-preferences` | `app/app-preferences.tsx` (4,386 bytes) | App-level preferences. | mobile-only |
| M27 | Workforce settings | `/workforce-settings` | `app/workforce-settings.tsx` (21,260 bytes) | Payroll/workforce configuration. | both (web W15) |
| M28 | Workforce timesheets (+ detail) | `/workforce-timesheets`, `/workforce-timesheets/[id]` | `app/workforce-timesheets.tsx` (26,457 bytes) | Timesheet list + detail. | both (web W12) |
| M29 | Workforce leave balances | `/workforce/leave-balances` | `app/workforce/leave-balances.tsx` (15,604 bytes) | Leave balances admin view. | both (web W13) |
| M30 | Workforce leave requests | `/workforce/leave-requests` | `app/workforce/leave-requests.tsx` (15,008 bytes) | Leave request queue. | both (web W14) |
| M31 | Workforce award preview | `/workforce/award-preview` | `app/workforce/award-preview.tsx` (189-byte re-export) | Award/rate preview. Target not read — verify on build. | mobile-only |
| M32 | Workforce payroll configuration | `/workforce/payroll-configuration` | `app/workforce/payroll-configuration.tsx` (197-byte re-export) | Payroll configuration. Target not read — verify on build. | mobile-only |
| M33 | Workforce payroll export | `/workforce/payroll-export` | `app/workforce/payroll-export.tsx` (190-byte re-export) | Payroll export. Target not read — verify on build. | mobile-only |
| M34 | Workforce work settings | `/workforce/work-settings` | `app/workforce/work-settings.tsx` (189-byte re-export) | Work settings. Target not read — verify on build. | mobile-only |
| M35 | Workforce employment engagements (+ detail/history/rates) | `/workforce/employment-engagements`, `…/[id]`, `…/[id]/history`, `…/[id]/rates`, `…/new` | `app/workforce/employment-engagements/*` | Employment terms/engagements for staff. | mobile-only |
| M36 | Manager roster hub | `/manager/roster` (+ `acknowledgements`, `approvals`, `audit`, `calendar`, `copy-week`, `coverage`, `operations`, `publish`, `shift-editor`, `staff`, `templates`, `validate`) | `app/manager/roster/*` (thin re-exports) → `features/parity/roster.tsx` (41,747 bytes; + `rosterLegacy.tsx`) | Full roster manager: build, validate, publish, copy week, coverage, approvals, audit, templates, staff, shift editor. One hub screen with 12 sub-views — build as one screen + sub-view states, not 13 screens. | both (web W29) — parity implementation; check before duplicating |
| M37 | Explore home | `/explore` | `app/explore/index.tsx` (3,927 bytes) | Discover home: blog/news/learning/hubs entry. | mobile-only |
| M38 | Explore blog | `/explore/blog` | `app/explore/blog.tsx` (159-byte re-export) | Blog list. | mobile-only |
| M39 | Explore news | `/explore/news` | `app/explore/news.tsx` (159-byte re-export) | News list. | mobile-only |
| M40 | Explore learning | `/explore/learning` | `app/explore/learning.tsx` (167-byte re-export) | Learning list. | mobile-only |
| M41 | Explore article | `/explore/article/[slug]` | `app/explore/article/[slug].tsx` (458 bytes) | One blog/news article. | mobile-only |
| M42 | Explore hubs | `/explore/hubs`, `/explore/hubs/[hub]`, `/explore/hubs/post/[id]` | `app/explore/hubs/*` | Hub list, one hub, one hub post. | mobile-only |
| M43 | Explore organisation | `/explore/organization/[slug]` | `app/explore/organization/[slug].tsx` (4,828 bytes) | Public organisation profile. | mobile-only |
| M44 | Explore talent board | `/explore/talent-board` | `app/explore/talent-board.tsx` (8,889 bytes) → `roles/shared/talent-board` | Public talent board. Role talent-board routes re-export the same component (explorer adds `compose=1` direct-create handoff). | both (web W41) |
| M45 | Marketplace home / catalogue (+ filters, transfers) | `/marketplace`, `/marketplace/catalogue`, `/marketplace/filters`, `/marketplace/transfers` | `app/marketplace/index.tsx` (188-byte re-export), `catalogue.tsx` (9,854 bytes), `filters.tsx`, `transfers.tsx` (4,419 bytes) → `features/parity/marketplace.tsx` (71,188 bytes) | Buy/sell marketplace: catalogue, filters, transfers. | mobile-only |
| M46 | Marketplace item detail (+ report) | `/marketplace/items/[id]`, `…/report` | `app/marketplace/items/[id]/*` | One listing + report action. | mobile-only |
| M47 | My listings (+ detail) | `/marketplace/mine`, `/marketplace/mine/[id]` | `app/marketplace/mine/*` | Seller's own listings. | mobile-only |
| M48 | Marketplace exchanges (+ detail) | `/marketplace/exchanges`, `/marketplace/exchanges/[id]` | `app/marketplace/exchanges/*` | Exchange offers. | mobile-only |
| M49 | New listing wizard | `/marketplace/new` (audience, category, details, photos, review, seller) | `app/marketplace/new/*` (6 × ~190-byte steps) | 6-step add-item wizard. Build as one flow. | mobile-only |
| M50 | Ethical marketplace — access / grants / pharmacy / requests | `/marketplace/ethical/access`, `/grants`, `/pharmacy`, `/requests` | `app/marketplace/ethical/*` (~197–199 bytes each) → `features/parity/ethicalMarketplace.tsx` (32,437 bytes) | Ethical/medicines marketplace gates + requests. | mobile-only |
| M51 | Ethical inventory (+ scan, import, lots) | `/marketplace/ethical/inventory`, `…/scan`, `…/import`, `…/lots` | `app/marketplace/ethical/inventory/*` | Stock inventory management. `import`/`lots` subdirs not fetched — contents unverified. | mobile-only |
| M52 | Ethical listings (+ new) | `/marketplace/ethical/listings`, `…/new` | `app/marketplace/ethical/listings/*` | Ethical listings + create. `new` subdir not fetched — contents unverified. | mobile-only |
| M53 | Ethical transfers (+ detail) | `/marketplace/ethical/transfers`, `…/[id]` | `app/marketplace/ethical/transfers/*` | Transfers between pharmacies. `[id]` subdir not fetched — contents unverified. | mobile-only |
| M54 | Finance home | `/finance` | `app/finance/index.tsx` (174-byte re-export) → `features/parity/finance.tsx` (33,460 bytes) | Finance workspace home. | mobile-only |
| M55 | Finance BAS | `/finance/bas` | `app/finance/bas.tsx` (173-byte re-export) | BAS statement. | mobile-only |
| M56 | Finance customers (+ new) | `/finance/customers`, `…/new` | `app/finance/customers/*` | Customer list + add. | mobile-only |
| M57 | Finance expenses (+ new, receipt) | `/finance/expenses`, `…/new`, `…/[id]/receipt` | `app/finance/expenses/*` | Expense list, add, receipt view. | mobile-only |
| M58 | Finance invoices (detail history/payment) | `/finance/invoices/[id]/history`, `…/payment` | `app/finance/invoices/[id]/*` (185 bytes each — re-exports; targets not read) | Invoice payment history + pay action. Verify target on build. | mobile-only |
| M59 | Finance items (+ new) | `/finance/items`, `…/new` | `app/finance/items/*` | Billable items + add. | mobile-only |
| M60 | Finance receipts | `/finance/receipts/[id]` | `app/finance/receipts/[id].tsx` (177 bytes) | One receipt. | mobile-only |
| M61 | Finance received (+ detail) | `/finance/received`, `…/[id]` | `app/finance/received/*` | Received payments. | mobile-only |
| M62 | Rewards pills | `/rewards/pills` | `app/rewards/pills.tsx` (177 bytes) → `features/parity/trustRewards.tsx` (`TrustRewardsScreen`, `screen="pills"`) | Trust/rewards hub (pills). **Different screen from M111** (role pills): this is the rewards hub; M111 is the in-workspace pills screen. Do not merge. | mobile-only |
| M63 | Settings (mobile) | `/settings/mobile` | `app/settings/mobile.tsx` (20,821 bytes) | Full mobile settings. **No web equivalent** (web has no standalone settings route). | mobile-only |
| M64 | Share — saved | `/share/saved` | `app/share/saved.tsx` (5,506 bytes) | Saved/shared items (QR shares). | mobile-only |
| M65 | Share — scan (QR) | `/share/scan` | `app/share/scan.tsx` (5,908 bytes) | QR code scanner. | mobile-only |
| M66 | Share — worker (profile QR) | `/share/worker` | `app/share/worker.tsx` (5,841 bytes) | Worker profile QR share. | mobile-only |
| M67 | Membership apply | `/membership/apply/[token]` | `app/membership/apply/[token].tsx` (81 bytes) | Token-gated membership application. | mobile-only (web has `/membership/apply/:token` in the Vite router — same flow, Public-file surface) |
| M68 | Referee questionnaire | `/referee/questionnaire/[token]` | `app/referee/questionnaire/[token].tsx` (61 bytes) | Token-gated referee questionnaire. | both (web W61) |
| M69 | Referee reject | `/onboarding/referee-reject/[token]` | `app/onboarding/referee-reject/[token].tsx` (157 bytes) | Referee decline page. | both (web W62) |
| M70 | Profile network (QR) | `/profile/network` | `app/profile/network.tsx` (72 bytes) | Profile QR / network sharing. | mobile-only |
| M71 | Profile ratings (+ history, report) | `/profile/ratings`, `…/history`, `…/[id]/report` | `app/profile/ratings/*` | Ratings on a profile + report action. | mobile-only |
| M72 | Owner setup — onboarding | `/setup/owner/onboarding` | `app/setup/owner/onboarding.tsx` (58-byte re-export) → `roles/owner/setup-onboarding.tsx` (10,942 bytes; steps in `roles/owner/onboarding/`: `_context`, `parts`, `review`, `step1–3`) | First-run owner setup, 3 steps + review. | both (web W59) |
| M73 | Owner setup — pharmacies | `/setup/owner/pharmacies` | `app/setup/owner/pharmacies.tsx` (56-byte re-export) → `roles/owner/setup-pharmacy.tsx` (5,520 bytes) | First-run owner setup: add pharmacies. | both (web W60) |
| M74 | Not found (404) | `+not-found` | `app/+not-found.tsx` (994 bytes) | Mobile 404. | mobile-only |

Note: `app/invoices.tsx` (1,035 bytes) is a **redirect, not a screen** — it routes to `/<persona>/invoice` (explorers go to their dashboard). Do not build it. `app/shared/chat.tsx` (48 bytes) re-exports the shared chat (M108).

### §4.2 Owner — `app/owner/` (tabs §2)

| # | Screen | Route | Source file | Purpose (one line) | Platform |
|---|---|---|---|---|---|
| M75 | Owner dashboard | `/owner/dashboard` | `roles/owner/dashboard.tsx` (16,466 bytes) | Owner home: metrics, activity, next shifts. | mobile-only (web W25 is the desktop counterpart — same content, different layout) |
| M76 | Owner profile (+ profile detail) | `/owner/profile`, `/owner/profile-detail` | `roles/owner/profile.tsx` (16,849 bytes), `profile-detail.tsx` (23,292 bytes) | Owner profile + full detail edit. | mobile-only |
| M77 | Owner pharmacies (+ detail/edit/locums/staff) | `/owner/pharmacies`, `…/[id]`, `…/[id]/edit`, `…/[id]/locums`, `…/[id]/staff`, `/owner/pharmacy`, `/owner/pharmacies/add` | `roles/owner/pharmacies/` (`index.tsx` 10,323 bytes, `[id].tsx`, `add.tsx`) + `roles/shared/pharmacies/` (form 77,956 bytes, `LocumManager.tsx`, `StaffManager.tsx`, `PharmacyOverviewContainer.tsx`) | Pharmacy list, detail, edit, locums, staff. | both (web W27) |
| M78 | Owner chain | `/owner/chain` | `roles/owner/chain/ChainScreen.tsx` (16,177 bytes) | Chain view across pharmacies. | both (web W28) |
| M79 | Owner staff | `/owner/staff` | `roles/owner/staff/index.tsx` (7,044 bytes) | Staff list for the owner. | mobile-only (web staff management lives inside PharmacyPage W27) |
| M80 | Owner locums | `/owner/locums` | `roles/owner/locums/index.tsx` (6,929 bytes) | Locums & favourites. | mobile-only |
| M81 | Owner subscription seats | `/owner/subscription-seats` | `roles/owner/subscription-seats.tsx` (15,096 bytes; + `SubscriptionCancellationDialog.tsx`) | Subscription seats + cancellation flow. | mobile-only |
| M82 | Owner onboarding | `/owner/onboarding` (step1–3, review) | `app/owner/onboarding/*` → `roles/owner/onboarding/` (`step1.tsx`, `step2.tsx`, `step3.tsx`, `review.tsx`, `_context.tsx`, `parts.tsx`) | Owner onboarding, 3 steps + review. | mobile-only (web W26 is the desktop counterpart) |
| M83 | Owner post-shift | `/owner/post-shift` | `roles/owner/post-shift.tsx` (65-byte re-export) → `roles/shared/shifts/PostShiftScreen.tsx` | Post a shift — the 5-step wizard (§3.8). Shared by owner/org/admin (their `post-shift.tsx` files are all 65-byte re-exports of the same screen). | both (web W30) |
| M84 | Owner More | `/owner/more` | `app/owner/more.tsx` (651 bytes) → `components/shell/MoreScreen.tsx` + `RecentActivity` | More menu (roster, timesheets, leave, attendance, calendar, pharmacies, chain, staff, locums, workforce, hub, invoices, finance, pills, subscription, talent board, marketplace, learning) + activity feed. One More design, per-role items. | mobile-only |

Owner also reaches shared M106 (shifts: `app/owner/shifts/` index/[id]/create + `[id]/applications`), M107 (calendar), M108 (chat + `messages/[id]`), M109 (hub), M110 (invoice + `[id]`/new), M111 (pills), M9 (notifications), M44 (talent board), M101 (learning).

### §4.3 Organisation — `app/organization/` (tabs §2)

| # | Screen | Route | Source file | Purpose (one line) | Platform |
|---|---|---|---|---|---|
| M85 | Organisation dashboard | `/organization/dashboard` | `roles/organization/dashboard.tsx` (16,127 bytes) | Org home. | mobile-only (web W45 counterpart) |
| M86 | Organisation profile | `/organization/profile` | `roles/organization/profile.tsx` (14,432 bytes) | Org profile. | mobile-only |
| M87 | Organisation invite | `/organization/invite` | `roles/organization/invite.tsx` (34,138 bytes) | Invite staff/admins. | both (web W46) |
| M88 | Organisation pharmacies (+ claims, detail/edit/locums/staff) | `/organization/pharmacies`, `…/[id]`, `…/[id]/edit`, `…/[id]/locums`, `…/[id]/staff`, `…/claims`, `…/add` | `app/organization/pharmacies/*` (`index.tsx` 4,560 bytes, `claims.tsx` 10,870 bytes, `[id].tsx`, `add.tsx`) + `roles/shared/pharmacies/` | Pharmacy list incl. membership claims queue, detail, edit, locums, staff. | both (web W27) |
| M89 | Organisation billing | *(no `app/organization/` route file found)* | `roles/organization/billing.tsx` (2,909 bytes) | Billing screen exists in code but no route file was found for it at #281. **Verify how it is reached (profile? dashboard?) before building — do not invent a route.** | unknown — flag |
| M90 | Organisation More | `/organization/more` | `app/organization/more.tsx` (1,047 bytes) → `MoreScreen` | More menu (post shift, roster, timesheets, leave, attendance, calendar, chain, invite, workforce, hub, invoices, finance, pills, talent hub, marketplace, learning). | mobile-only |

Org also reaches M83 (post-shift), M106 (shifts), M107, M108, M109, M110, M111, M9, M44 (talent board, labelled "Talent Hub" in org More).

### §4.4 Admin — `app/admin/` (tabs §2; stack mode)

| # | Screen | Route | Source file | Purpose (one line) | Platform |
|---|---|---|---|---|---|
| M91 | Admin home | `/admin` (index) | `app/admin/index.tsx` (13,157 bytes) | Admin home for the selected pharmacy (workspace switcher: `AdminWorkspaceSwitchProvider`). | mobile-only (web W47 counterpart) |
| M92 | Admin pharmacies (+ detail/edit/locums/staff) | `/admin/pharmacies`, `…/[id]`, `…/[id]/edit`, `…/[id]/locums`, `…/[id]/staff`, `…/add` | `app/admin/pharmacies/*` (`[id].tsx` 2,177 bytes, `add.tsx`) + `roles/shared/pharmacies/` | Pharmacy list + detail for admins. | both (web W48) |
| M93 | Admin More | `/admin/more` | `app/admin/more.tsx` (1,317 bytes) → `MoreScreen` | More menu (attendance approvals, roster, timesheets, leave, calendar, pharmacies, workforce, hub, pills, profile, profile QR). | mobile-only |

Admin also reaches M83 (post-shift, gated on `canManageRoster`), M106 (shifts), M107, M108, M109, M110, M111, M9. Admin has no `dashboard.tsx` — home is `index.tsx`.

### §4.5 Worker — pharmacist + otherstaff (`app/pharmacist/`, `app/otherstaff/`, tabs §2 via `useWorkerShell`)

| # | Screen | Route | Source file | Purpose (one line) | Platform |
|---|---|---|---|---|---|
| M94 | Worker home | `/pharmacist/dashboard`, `/otherstaff/dashboard` | `roles/pharmacist/dashboard.tsx` (294 bytes) + `roles/otherstaff/dashboard.tsx` (296 bytes) — both re-exports → `roles/shared/dashboard/WorkerHome.tsx` (22,760 bytes; + `workerHomeLogic.ts`, `WorkerShiftPreviews.tsx`) | Worker home: next shifts, hours, activity. **One design shared by both roles.** | mobile-only (web W49 counterpart) |
| M95 | Worker profile — pharmacist | `/pharmacist/profile` + 7 tabs (`profile-basic-info`, `profile-bio`, `profile-identity`, `profile-payment`, `profile-rate`, `profile-referees`, `profile-skills`) | `roles/pharmacist/profile.tsx` (14,148 bytes) + `roles/pharmacist/profile-tabs/` (`BasicInfoScreen`, `BioScreen`, `IdentityScreen`, `PaymentScreen`, `RateScreen`, `RefereesScreen`, `SkillsScreen`) | Pharmacist profile with 7 tabs incl. rate + payment. | mobile-only (web W50 counterpart) |
| M96 | Worker profile — other staff | `/otherstaff/profile` + 8 tabs (same 7 minus rate, plus `profile-regulatory`) | `roles/otherstaff/profile.tsx` (13,189 bytes) + `roles/otherstaff/profile-tabs/` (same + `RegulatoryScreen.tsx` 13,923 bytes, no `RateScreen`) | Other-staff profile with 8 tabs incl. regulatory. | mobile-only (web W57 counterpart) |
| M97 | Worker availability | `/pharmacist/availability`, `/otherstaff/availability` | `roles/shared/availability/SetAvailabilityScreen.tsx` (64,558 bytes; + `AvailabilityDatesOffPanel`, `AvailabilityReviewPanel`, radius map) | Set availability (dates off, radius, review). | both (web W55) |
| M98 | Worker publish availability | `/pharmacist/publish-availability`, `/otherstaff/publish-availability` | `roles/pharmacist/publish-availability.tsx` (227 bytes) + `roles/otherstaff/publish-availability.tsx` (227 bytes) | Publish-availability entry (shortcut into M97 flow). Verify target on build — both files are thin. | mobile-only |
| M99 | Worker roster | `/pharmacist/roster`, `/otherstaff/roster` | `app/*/roster.tsx` (179 bytes each) → shared roster | Worker's own roster. | both (web W54) |
| M100 | Worker interests | `/pharmacist/interests`, `/otherstaff/interests` | `roles/pharmacist/interests.tsx` (349 bytes), `roles/otherstaff/interests.tsx` (265 bytes) | Worker's own talent pitches/interests. **Verify against the shared talent board (M44) on build — may be a filtered view of the same screen, not a new design.** | mobile-only |
| M101 | Worker learning | `/pharmacist/learning`, `/otherstaff/learning`, `/explorer/learning`, `/owner/learning`, `/organization/learning` | `roles/pharmacist/learning.tsx` (12,735 bytes); other roles re-export it | Learning materials. One design, all roles. | both (web W42) |
| M102 | Worker More | `/pharmacist/more`, `/otherstaff/more` | `app/*/more.tsx` (676/678 bytes) → `MoreScreen` | More menu (roster/invoices swap by tab 3, attendance, hours, leave, calendar, availability, memberships, talent board, timesheets, team roster, employment terms, finance, pill rewards, hub, learning, marketplace, profile, ratings, help). | mobile-only |

Worker also reaches M106 (shifts incl. `shifts/[id]`), M107, M108 (chat + `messages/[id]`), M109 (hub), M110 (invoice + `[id]`/new), M56-equivalent memberships (`roles/*/memberships.tsx` 66 bytes → shared `ManageMembershipsScreen`), M9 (notifications), M44 (talent board).

### §4.6 Explorer — `app/explorer/` (tabs §2; own layout)

| # | Screen | Route | Source file | Purpose (one line) | Platform |
|---|---|---|---|---|---|
| M103 | Explorer dashboard | `/explorer/dashboard` | `roles/explorer/dashboard.tsx` (13,326 bytes; + `dashboardModel.ts`, `explorerHomeModel.ts`) | Explorer home (discovery-led, not work-led). | mobile-only (web W49 is the desktop counterpart, but explorer home is its own design — do not copy the worker home) |
| M104 | Explorer profile (+ 5 tabs) | `/explorer/profile` + `profile-basic-info`, `profile-bio`, `profile-identity`, `profile-interests`, `profile-referees` | `roles/explorer/profile.tsx` (12,053 bytes) + `roles/explorer/profile-tabs/` (`BasicInfoScreen`, `BioScreen`, `IdentityScreen`, `InterestsScreen`, `RefereesScreen`) | Explorer profile with 5 tabs (interests instead of payment/rate/skills). | mobile-only (web W58 counterpart) |
| M105 | Explorer More | `/explorer/more` | `app/explorer/more.tsx` (60 bytes) → `MoreScreen` | More menu (availability, calendar, marketplace, learning, profile, memberships, interests, ratings, pill rewards, help). | mobile-only |

Explorer also reaches M106 (shifts: `app/explorer/shifts/` index/[id] — public board only), M44 (talent board, with compose handoff), M107, M108, M101, M9, M97 (availability). Explorer has no invoices/roster/post-shift/pills tab — those live in More or not at all.

### §4.7 Shared role screens (one design, used by several personas)

| # | Screen | Route (examples) | Source file | Purpose (one line) | Platform |
|---|---|---|---|---|---|
| M106 | Shifts board | `/owner/shifts`, `/organization/shifts`, `/admin/shifts`, `/pharmacist/shifts`, `/otherstaff/shifts`, `/explorer/shifts` (+ `[id]`, `/owner/shifts/create`, `/owner/shifts/[id]/applications`) | `roles/shared/shifts/` (`ShiftsScreen.tsx`, `PublicShiftsView.tsx` 38,433 bytes, `CommunityShiftsView.tsx`, `ConfirmedShiftsView.tsx`, `HistoryShiftsView.tsx`, `WorkerBookedShifts.tsx`, `OwnerAssignedShiftBoard.tsx`, `AnonymousShiftBoardScreen.tsx`, `SharedShiftLandingScreen.tsx`, `ShiftBoardTabsPage.tsx`, `ShiftSectionTabs.tsx`, `ShiftWeekStrip.tsx`) | The shift board in all its views: public, community, active, confirmed, history, booked, detail, applications, anonymous. Build as one board with view states + role gating, not separate screens per role. | both (web W35–W40, W51–W53) |
| M107 | Calendar | `/<role>/calendar` (all roles) | `roles/shared/calendar/index.tsx` (57,736 bytes; + `CalendarOperationsPanel.tsx`, `CalendarScopeGate.tsx`) | Shared calendar with scope gating per role. | both (web W44) |
| M108 | Chat | `/<role>/chat`, `/<role>/messages/[id]`, `/shared/chat` | `roles/shared/chat/` (`ChatPage.tsx` 16,711 bytes, `ChatSidebar.tsx`, `ChatListItem.tsx`, `NewChatModal.tsx`, `NewGroupModal.tsx`, `GroupManageModal.tsx`, `ChatMuteControl.tsx`, `ChatPrivacyControls.tsx`, `ChatReportDialog.tsx`) + `roles/shared/messages/[id].tsx` (60,873 bytes) | Chat list + room + new chat/group + mute/privacy/report. | both (web W43) |
| M109 | Pharmacy hub | `/<role>/hub` | `roles/shared/hub/HubScreen.tsx` (54,867 bytes; + `HubFeed.tsx` 37,152 bytes, `PostCard.tsx`, `PostComposer.tsx`, `PollComposer.tsx`, `HubPlaceholder.tsx` 746 bytes — see §6) | Community feed + composer + polls. | both (web W19) |
| M110 | Invoices | `/<role>/invoice`, `…/invoice/[id]`, `…/invoice/new` | `roles/shared/invoices/` (`InvoiceList.tsx`, `InvoiceGenerate.tsx` 33,935 bytes, `InvoiceDetail.tsx` 28,044 bytes, `FinanceWorkspace.tsx` 42,618 bytes, `FinanceInvoiceEditor.tsx`, `InvoiceReminderDialog.tsx`, `MobileInvoiceStats.tsx`) | Invoice list, generate, detail, finance workspace. | both (web W32–W34) |
| M111 | Pills (in-workspace) | `/owner/pills`, `/organization/pills`, `/admin/pills`, `/admin/[pharmacyId]/pills` | `roles/shared/pills/PillsScreen.tsx` (19,094 bytes) | Pill rewards inside a workspace. **Not M62** (rewards hub). | both (web W10) |

**Mobile total: M1–M111 = 111 entries.** (74 shared top-level + 10 owner + 6 org + 3 admin + 9 worker + 3 explorer + 6 shared role screens. Five More entries and two worker-profile variants are per-role variants of shared designs — the underlying designs are fewer than 111; the entry count is the build checklist.)

## §5 — Stubs, thin wrappers, and "design the real screen" flags

- **No 48-byte stub screens remain at #281.** The two flagged in the main inventory are resolved: `OwnerPillsPage` deleted (real `PillsScreen` now, M111); `app/notifications.tsx` now wraps a real screen (M9).
- **Thin wrappers (real screen behind them — build the target, not the wrapper):** all `app/<role>/*.tsx` 47–80-byte re-exports; `Admin*Page.tsx` web wrappers (§3.4); `PosterShiftDetailPage.tsx` (629 bytes, wrapper over ActiveShiftsPage); `PostShiftPage.tsx` (host for the wizard); `app/admin-invitations.tsx`, `app/alert-settings.tsx`, `app/personal-calendar.tsx`, `app/invoices.tsx` (**redirect, not a screen** — do not build).
- **Design the real screen (no usable implementation to copy):**
  - `roles/shared/hub/HubPlaceholder.tsx` (746 bytes) — check whether the hub ever renders this placeholder; if it is a real empty state, design it properly.
  - `roles/shared/invoices/InvoicesPlaceholder.tsx` (761 bytes) — same check.
  - `roles/shared/dashboard/` worker/manager home fallbacks (`workerFallback.test.mjs` exists — check the fallback empty state).
  - Explorer `shifts/confirmed` + `shifts/history` + `shifts/community` (web) — redirects by design; mobile explorer has no equivalent routes. Do not design booked-shift screens for explorer.
  - `app/invoices.tsx` redirect and explorer redirects (§3.7) — no screens.
- **Verify on build (route/target not confirmed at #281):** M89 organisation billing (no route found); M31–M34 workforce re-export targets; M58 finance invoice history/payment targets; M12 personal calendar target contents; M98 publish-availability targets; M100 interests vs talent board; M51–M53 ethical `import`/`lots`/`new`/`[id]` subdirs (not fetched); `roles/shared/shifts/ShiftsBoard`, `ActiveShiftsPage`, `utils` subdirs (not fetched); `roles/owner/pharmacies/[id]`, `roles/organization/shifts`, `roles/pharmacist/{invoice,messages,shifts}` subdirs (not fetched).

## §6 — Totals

| File area | Count | Method |
|---|---|---|
| Vite route entries (`frontend_web/src/main.tsx` @ #281) | **191** (was 176 @ main) | Counted `path:` occurrences |
| Vite distinct relative path strings | **94** (was 75 @ main) | `grep -o "path: '…'"` unique |
| **Web dashboard design-unique screens (W1–W62)** | **62** | Entries in §3 (redirects and per-role duplicates collapsed) |
| Mobile route `.tsx` files under `app/` (fetched listings) | **191** (132 <300-byte re-exports, 59 real) | Directory listings @ #281 |
| Mobile real screen files under `roles/` (fetched listings) | **188** (161 real ≥300 bytes) | Directory listings @ #281 |
| **Mobile design-unique screens (M1–M111)** | **111** | Entries in §4 |
| **Total in this Figma file** | **173** | 62 + 111 |

## §7 — Appendix: Vite-served public/auth routes — DO NOT BUILD HERE

These routes exist in the Vite router (`main.tsx` L165–197, L420–461) but belong to the **Public Figma file** (Next.js owns the public surface; `landing_next/next.config.ts` redirects/proxies them). Listed only so the dashboard builder does not duplicate them: `/` (LandingPage), `/pricing`, `/pricing/organization`, `/login`, `/register`, `/otp-verify`, `/mobile-verify`, `/mobile-checkout-return`, `/password-reset`, `/reset-password/:uid/:token`, `/terms-of-service`, `/privacy-policy`, `/account-deletion`, `/shifts/public-board`, `/talent/public-board`, `/shifts/link`, `/share/qr`, `/organization/:slug`, `/membership/apply/:token`, `/onboarding/owner` (same screen as W26). Overlap rule: one public set (Next), one dashboard set (Vite) — never two copies of the same screen.

## §8 — Recommended build order

1. **Tokens + core components** (§1): decided logo-pixel tokens + Set A navy; Button, TextField, SectionCard, Pill/Chip, SegmentTabs, PageHeader, BottomSheet/Dialog, SkillGlyph, VerificationBadges, ProgressStepper, MetricStrip, ConfirmDialog, InitialsAvatar. Define Input/Select/Dropdown from MUI/Paper patterns (none exists in code).
2. **Shells** (§2): web DashboardShell/SideNav/TopBar; mobile PersonaShell/ShellTabBar (incl. hero-bar variant + capability gating)/ShellHeader/MoreScreen.
3. **Shared screens every persona uses:** M106 shifts board, M44/W41 talent board, M108/W43 chat, M107/W44 calendar, M110/W32–34 invoices, M109/W19 hub, M111/W10 pills, M97/W55 availability.
4. **Post Shift wizard** (§3.8, W30/M83) — the biggest single flow; 5 steps + conditional Review.
5. **Per-persona dashboards + overviews:** W25/W45/W47/W49 + M75/M85/M91/M94/M103.
6. **Owner/org/admin management:** pharmacies (W27/M77, M88, M92), chain (W28/M78), roster (W29/M36), staff/locums (M79/M80), invite (W46/M87), subscription (M81), billing (M89 — after verification).
7. **Workforce + attendance:** timesheets, leave, my-hours/my-leave, attendance hub, kiosk (W20) + PIN/link (W21/W22).
8. **Ratings / cancellations / offers / team cover / alerts** (W1–W4, W7–W9, W11).
9. **Onboarding + setup + referee** (W26/W50/W57/W58/W59–W62, M72/M73/M82/M95/M96/M104).
10. **Mobile-only areas:** explore (M37–M44), marketplace (M45–M53), finance (M54–M61), rewards (M62), settings (M63), share (M64–M66), next-shifts (M13), ratings/shift-reviews (M20/M21), app preferences (M26).
11. **Edge states last:** logout (W23), 404s (W24/M74), access-denied (M10), offline changes (M11), empty states (hub/invoice placeholders, §5).

## §9 — Capture plan: Expo Web 390 px vs code-only

- **Expo Web capture at 390 px (all mobile entries M1–M111):** the running Expo Web app is the visual source for every mobile screen. Mandatory for the mobile-only areas, which have no web equivalent and no other visual reference: explore (M37–M44), marketplace (M45–M53), finance (M54–M61), rewards (M62), settings mobile (M63), share (M64–M66), next-shifts (M13), manager roster (M36), workforce mobile screens (M27–M35), attendance hub (M19), app preferences (M26). Capture per persona (owner/org/admin/worker/explorer) so tab-bar and More variants are recorded.
- **Vite capture at 1440 px (all web entries W1–W62):** capture the running Vite dashboard, not Expo. Web screens are desktop layouts; do not derive them from 390 px captures.
- **Code-only builds (no meaningful capture — build from source + tokens):** kiosk W20 (Tauri full-screen tablet; capture the kiosk build if available, else code-only); token-gated screens W61/W62/M67–M69 (need a valid token to render — build from code, capture only with a test token); logout W23, 404s W24/M74, access-denied M10 (trivial states); redirect-only routes (no screen); M89 organisation billing (unverified route — resolve first).
- **Parity screens — check before duplicating:** M19 (attendance), M22 (team cover), M36 (roster), M45/M50/M54 (marketplace/ethical/finance), M62 (trust rewards) are thin routes over `features/parity/*` components that render web-equivalent UI inside the app. The builder must read the parity component first: where it genuinely shares the web design, build once and note the shared component; where it diverges at 390 px, capture it.

## §10 — What could not be verified

- **No runtime check:** whether every listed route actually renders. All entries are code-verified (router + file existence + sizes), not run.
- **Not fetched at #281 (3rd-level dirs):** `app/marketplace/ethical/inventory/import`, `…/lots`, `…/listings/new`, `…/transfers/[id]`; `roles/shared/shifts/ShiftsBoard`, `ActiveShiftsPage`, `utils`; `roles/owner/pharmacies/[id]`; `roles/organization/shifts`; `roles/pharmacist/{invoice,messages,shifts}`. Routes under them are counted only where a parent listing named them.
- **Re-export targets not read:** M12 personal calendar, M31–M34 workforce screens, M58 finance invoice history/payment, M98 publish-availability, M100 interests vs talent board, M89 organisation billing routing.
- **Web sidebar page contents** beyond `main.tsx` imports were not re-read at #281 (sizes/dates from the main-head inventory); routes + source files are confirmed via imports.
- **Distinct absolute URL paths** for web were not expanded programmatically (191 entries; 94 distinct relative strings). Per-role expansion in §3 is by hand from the router listing.
- **No Figma work was done** (per task: read-only manifest; Figma untouched, no GitHub merges/comments/closes).
- One GitHub read returned "file does not exist" for `roles/owner/OwnerPillsPage.tsx` — treated as deleted at #281 (consistent with the new `roles/shared/pills/PillsScreen.tsx`). No HTTP 429 was hit on any read.
