# PR #283 full-pass completion report — ChemistTasker Figma mirror

**Branch:** `phase3/acceptance-20261202` · **PR:** #283 · **Head finished at:** `8f25af2c1da8235ac077b53dbc6b11c5419272f6` (2026-12-02 07:58:43 UTC) · **Completed:** 2026-12-02 (AEST) · **Coordinator:** depth-1 subagent, 64+ child agents, no self-review pass

> **Not presented to Eslam as finished.** Report delivered to Musy for the final check. Nothing here was merged, closed, commented on, or deployed by this pass (GitHub read-only).

## 1. What was built and verified

| File | Screens | Page | Variables |
|---|---|---|---|
| Public (`vEWO5rnUbT3nrjBQsH99TY`) | 49 (P01–P49) | `16:2` | `3:x` |
| Dashboard + Mobile (`v27mvg0NQIkUEWwxCAz7jG`) — Web | 62 (W1–W62) | `23:2` | `2:x` |
| Dashboard + Mobile — Mobile | 115 (M1–M115) | `26:2138` | `2:x` |
| **Total** | **226** | | |

**Counts re-verified live in Figma 2026-12-02 13:46 UTC** (`full-pass/count-live-pub.js`, `count-live-dash.js`): Public page 51 children (49 screen frames + 2 TEXT "placeholder" nodes); Web page 67 children (66 frames + 1 Button/Primary instance; 62 screens + 3 SPEC NOTE frames + 1 stray unnamed "Frame" `122:3137`); Mobile page 179 children (178 frames + 1 TEXT; 115 screens + SPEC NOTEs). W1–W9 / M1–M9 use single-digit frame names (W1, M1) — a regex counting only W01/M01 undercounts by 9 per file.

**Head moves folded in during the pass:** `6c8cec4a` (locked head at pass start) → `567ff208` (2026-12-02 01:18 UTC) → `f74eaa08` (merge of PR #284, 2026-12-02 03:19 UTC; #284 itself package.json-only) → `ae7c5175` → `8f25af2c`. Deltas: `full-pass/delta-567ff208.md`, `delta-f74eaa08.md`, `delta-ae7c5175.md`, `delta-8f25af2c.md`. `locked-head.json` updated to `8f25af2c`. Auto-deploy is ON — the tip may keep moving; the mirror is pinned to `8f25af2c` until the next delta.

**Step 1 completeness:** 4 mobile screens were missing from Figma and were built (M112–M115); no web or public screen was missing. 16 route entries were NOT verified (GitHub 429, hard stop — see open items).

## 2. Gate results (Front Package, separate agent per role)

| Gate | Result | Agent / report |
|---|---|---|
| 1a Design trio (impeccable + taste + brand-identity) | PASS per batch | `review-public-design.md`, `review-web-design.md`, `review-mobile-a-design.md`, `review-mobile-b-design.md` |
| 1b UI/UX (ui-ux-pro-max) | PASS per batch | `review-*-uiux.md` |
| 1c Copy / humanizer | PASS per batch — every word reviewed, copy verbatim from code | `review-*-copy.md` |
| 2 Assets manager | PASS — 8 repo assets verified at `8f25af2c` (decoded + viewed + git blob SHA matched); 5 USE swaps + 5 CREATE panels; nothing faked | `review-assets.md`, `fix-assets.md` |
| 3a Per-page marketer | PASS per batch, dissents recorded (M106 Pill vs outlined button; M83 mobile-default copy; M106 accept-dialog copy is a product decision) | `review-*-marketer.md` |
| 3b Per-page UX | PASS per batch | `review-*-ux.md` |
| 4 Senior frontend — Public | CONDITIONAL PASS → re-review CONDITIONAL PASS → §15.2 done — **CLOSED** | `senior-frontend-public.md` |
| 4 Senior frontend — Web | **CONDITIONAL PASS** (W61 screenshot + W43 check outstanding, evidence-only) | `senior-frontend-web.md` |
| 4 Senior frontend — Mobile A | CONDITIONAL PASS → re-review CONDITIONAL PASS → worker-variant re-verification **PASS** — **CLOSED** | `senior-frontend-mobile-a.md` |
| 4 Senior frontend — Mobile B | **CONDITIONAL PASS** (Sliders icon accepted omission) | `senior-frontend-mobile-b.md` |
| 5 Senior backend | PASS — no code changed, nothing to review (explicit) | `review-backend.md` |
| 6 Security | PASS — no secrets involved in a Figma-only pass (explicit) | `review-security.md` |
| 7 Musy final check | **PENDING** | this report |
| Re-verification sweep | Groups 1–4 done; Groups 5–6 NOT STARTED (quota) | `reverify-sweep.md` |

## 3. Fix waves (what changed in the files)

- Step 1 completeness: 4 missing mobile screens built (M112-M115); 16 route entries not verified (GitHub 429, hard stop).
- Black-fill audit + repair: Wave 3 helpers hardcoded Public 3:x IDs in the Dashboard file; 2,714 bindings rebound, 0 dead remaining.
- Public fixer: 121+ edits incl. follow-ups P06/P07/P42 + §15.2 wrapper hero.
- Web fixer: 121 edits + 2 repairs.
- Mobile B fixer: 18/18. Mobile A fixer + resume + follow-up: ShellTabBar geometry, hero Plus icon 130:25, M56/M57 button, M24 deletion.
- Worker-variant fixer: non-hero ShellTabBar variant 137:2 (390x60), 38 rebinds, active states re-applied (incl. Roster on M99), M101 Chat glyph repaired, every screen -20.
- M114: sign-out dialog clip fixed (buttons HUG, row FILL 326 right-aligned); confirm rebound to Button/Danger 9:130 (variable-bound color/status/error-fg 2:148).
- Tip-1 builders: 21 screens at 567ff208. Tip-2 builders: P14, republish W29/M36, My Hours W16/M15, copy M14/M9/W12/M28/M19.
- Tip-3 mobile builder: M83, M106, M77, M97 (M9 confirmed no change). Tip-3 web builder: 8 screens (W30/W35/W36/W39/W6/W27/W55/W20).
- Photo-swap assets fixer: 5 USE + 5 CREATE, all verified (fix-assets.md).
- Re-verify FAIL fixer: W36 offers-panel overflow + W35 twin fixed (inner 1056->1004); P37 missing reset-password error copy added (node 113:658, code ResetPasswordPage.tsx); P43 screen extended 785->1260, footer/annotation unclipped.

## 4. Coordinator rulings (govern unless Musy says otherwise)

- M106 Filters -> Pill + adjacent Sort: Pill (marketer dissent recorded).
- M83 preview copy -> mobile default ("No shifts found" / "No shifts match what you picked." + "Reset filters"; marketer dissent recorded).
- Two-button overflow (9 screens) fixed via btnWide+FILL, never shrink labels.
- F-02/F-03 off-scale type (12.5px Inter, 36px/22px Outfit) ruled APPROVED file steps, no rebind.
- Pill/Chip local frames accepted as file convention (library Pill cannot render labels >~46px; label overrides do not apply via API).
- M55 button clip ruled — manual two-line outlined button, verbatim label.
- M24 non-verbatim paraphrase sentence deleted (node 26:2875).
- M47 "Audience widening" sits BELOW "Scheduled widening" (code marketplace.tsx:604-607).
- Active tab is More on all non-tab routes (per-instance overrides).
- Worker shell needs a NON-HERO tab-bar variant (useWorkerShell.ts returns 4 tabs; hero gated on tabs.length === 5 && tabs[2]?.hero; worker bar 60pt, plain centre tab 22px CalendarCheck in 56x30 pill) — the + is a false affordance on worker screens.
- M106 Filters pill has NO Sliders icon (accepted omission — no glyph in library).
- #FCD27C is a code literal, not a decided token (bound to status/warning-fg-dark #F6C77E / neutral/dark-page #08111F, deviation captioned).
- NO page re-layout despite canvas overlaps (W16/W17 561px, M15/M16 415px, W30/W31 + W35/W36 from tip-3, P01/P02 ~936px pre-existing).
- GM-06-Q07 NARROWED at f74eaa08 (KEEP warns + publishes after acknowledgement); Eslam ruling now owed on the NARROWED rule. Other 5 contradictions + P10 unchanged.
- P01/P02/P03 hero caption contrast ("People at the heart of pharmacy." etc. over dark hair) is a DESIGN DECISION for Eslam/Musy (white pill/scrim or move) — left as built, not changed on fixer authority.
- state-foundation.json: Public COLLECTIONS are VariableCollectionId:2:2-2:6 (verified live 2026-12-02 13:46 UTC) — the NOTES §5 flag claiming otherwise was mistaken (it conflated collection IDs with variable IDs). The real split is VARIABLE IDs: Public VariableID:3:x, Dashboard VariableID:2:x. Never use a 2:x variable ID in the Public file or a 3:x variable ID in the Dashboard file (black-fill root cause).
- M112 reworked to Ratings history (/profile/ratings/history) after M21 was confirmed as /shift-reviews; M21 state record corrected here.
- M9 height: tip-2 copy says 790, tip-3 mobile says 948 — recorded 948 (latest report); re-measure live.
- M112 height: rework report says 698, close-out read-back says 600 — recorded 600 (latest verified); the 98px gap is unexplained in the reports; re-measure live.

## 5. What remains open

- Re-verify Groups 5-6 (quota): 22 public PASS* screens + 42 mobile-B screenshots owed; probe scripts full-pass/reverify-g5-pub.js + reverify-g6-mob.js ready with node-ID lists.
- P39/P40 body copy still unverified (PASS* — renders clean).
- M90/M92/M93 screenshots owed (PASS* — read-back clean).
- Web senior evidence-only: W61 screenshot + W43 check outstanding.
- P01/P02/P03 hero caption contrast — design decision owed (white pill/scrim or move the caption).
- P01/P02 page overlap ~936px (pre-existing, grows with the new photo panels) — page re-spacing pass out of scope.
- M9 height discrepancy (tip-2 790 vs tip-3 948) — re-measure live.
- M112 height discrepancy (rework 698 vs close-out 600) — re-measure live.
- M14/M15/M28/M36/M113/M115 sizes derived (-8 formula) — re-measure live to confirm.
- 27 rebound screens keep stale Wave 3 sizes in state — re-measure live.
- P01/P02/P03/P08/M1 sizes unverified after photo panels — re-measure live.
- Live-vs-Figma checks against App 3 (https://grassy-gray-flamingo-32.hostingersite.com, real staging data, direct links work via .htaccess) need a live browser task via Musy — generic subagents cannot drive a browser; browser.open returns nothing on the JS SPA. Caution: auto-deploy is on; a redeploy may wipe the .htaccess and break direct links again.
- P10 restriction-ladder ruling still needed from Eslam (blocks restriction UI only). 6 genuine contradictions stand (GM-16-W02, GM-06-Q07 narrowed, GM-08-Q11, GM-10-OD-10, GM-11-Q02, P10).
- Decisions owed by Eslam: M106 accept-dialog copy (conditional wording); M19 subtitle (no verbatim replacement in code); merge route (milestone-by-milestone vs cumulative #281); Supabase question (widget widget-7d6f2050, unanswered since 2026-12-02); P03 search/filter (product gap in code).
- Dark-mode check — no non-mutating verification method found yet.
- Focus double-ring not drawn; focus blue #0266B3 has no Figma variable.
- Mobile buttons 40px vs 44/48pt minima — file-wide, component-level.
- Default (non-overlap) terms-dialog state never drawn (since #281).
- 16 route entries NOT verified (GitHub 429 at Step 1) — re-check when the limit clears.
- Stray unnamed "Frame" 122:3137 + Button/Primary instance 122:3138 on the Web page (found in the live count) — tidy or confirm intentional.
- 2 TEXT "placeholder" nodes (71:662, 71:698) on the Public page (found in the live count) — tidy or confirm intentional.

## 6. Size derivations and stale sizes

- M14/M15/M28/M36/M113/M115 sizes use tip-2/build height - 8: tab-bar 68->80 (+12, Mobile A fixer) then worker-variant 80->60 (-20). Validated on M19 (tip-2 834 -> close-out 826 = -8 exactly). Re-measure live to confirm.
- Other 27 worker-variant rebound screens (M12, M13, M16, M17, M18, M20, M21, M22, M23, M25, M26, M27, M29, M30, M31, M32, M33, M34, M35, M95, M96, M98, M99, M100, M101, M102) keep their Wave 3 sizes in state — STALE (pre-shrink, may be 20px too tall and/or pre-fixer-wave). Re-measure live; do not compute from Wave 3 values.
- P01/P02/P03/P08/M1 sizes unchanged in state — photo panels added by the assets fixer; whether screens grew was not measured. Re-measure live.

## 7. Live verification

App 3 (Expo web) live at https://grassy-gray-flamingo-32.hostingersite.com with real staging data (Scarborough Pharmacist $60-70/hr; talent board 4 public candidates) and working direct links via .htaccess. Live-vs-Figma screen checks NOT done by this pass (needs a live browser via Musy). All Figma screens remain from-code until those checks run. Deployed dashboard https://diligent-goldenrod-ostrich-67.hostingersite.com is live but loading-only (no backend, runs 567ff208 code).

## 8. Per-screen results (226 screens, from `state-wave3.json`)

Status values: `built + screenshot-verified` (screenshot viewed) or `built + structurally verified` (read-back verified, screenshot owed — see open items). `gateBatch` is the Wave 3 batch for pre-pass screens; `full-pass` marks the Step 1 builds (M112–M115).

### Public (49 screens)

| Screen | Route | Source file | Size | Status |
|---|---|---|---|---|
| P01 | `/` | `frontend_web/landing_next/app/landing-page.tsx` | 1440x4340 | built + screenshot-verified |
| P02 | `/shifts/public-board` | `frontend_web/landing_next/migrated/pages/PublicJobBoardPage.tsx` | 1440x1611 | built + screenshot-verified |
| P03 | `/talent/public-board` | `frontend_web/landing_next/migrated/pages/PublicTalentBoardPage.tsx` | 1440x1694 | built + screenshot-verified |
| P06 | `/pricing` | `frontend_web/landing_next/migrated/pages/PricingPage.tsx + shared-core/src/domains/billing/locumPricing.ts` | 1440x1700 | built + screenshot-verified |
| P31 | `/login` | `frontend_web/landing_next/migrated/pages/login.tsx` | 1440x1683 | built + screenshot-verified |
| P32 | `/register` | `frontend_web/landing_next/migrated/pages/register.tsx` | 1440x1661 | built + screenshot-verified |
| P04 | `/shifts/link` | `frontend_web/landing_next/migrated/pages/SharedShiftLandingPage.tsx` | 1440x1147 | built + screenshot-verified |
| P05 | `/organization/:slug` | `frontend_web/landing_next/migrated/pages/PublicOrganizationPage.tsx` | 1440x1038 | built + screenshot-verified |
| P07 | `/pricing/organization` | `frontend_web/landing_next/migrated/pages/OrganizationPricingPage.tsx` | 1440x1950 | built + screenshot-verified |
| P08 | `/marketplace` | `frontend_web/landing_next/app/(public)/marketplace/page.tsx + marketplace-catalogue.tsx` | 1440x2483 | built + screenshot-verified |
| P09 | `/marketplace/new` | `frontend_web/landing_next/features/marketplace/add-item-wizard.tsx` | 1440x2604 | built + screenshot-verified |
| P10 | `/marketplace/mine` | `frontend_web/landing_next/features/marketplace/goods-listings-v2.tsx` | 1440x1160 | built + screenshot-verified |
| P11 | `/marketplace/exchanges` | `frontend_web/landing_next/features/marketplace/workspace.tsx (GoodsWorkspace view=exchanges)` | 1440x1045 | built + screenshot-verified |
| P12 | `/marketplace/transfers` | `frontend_web/landing_next/features/marketplace/internal-transfers.tsx` | 1440x1362 | built + screenshot-verified |
| P13 | `/marketplace/catalogue` | `frontend_web/landing_next/features/marketplace/catalogue-proposals.tsx` | 1440x1796 | built + screenshot-verified |
| P14 | `/marketplace/items/:id/:slug` | `frontend_web/landing_next/app/(public)/marketplace/items/[id]/[slug]/marketplace-item.tsx` | 1440x1707 | built + screenshot-verified |
| P15 | `/marketplace/medicines` | `frontend_web/landing_next/app/(public)/marketplace/medicines/page.tsx` | 1440x1107 | built + screenshot-verified |
| P16 | `/marketplace/ethical` | `frontend_web/landing_next/features/marketplace/ethical-workspace-v2.tsx (view=home) + workspace.tsx (EthicalOverview)` | 1440x1241 | built + screenshot-verified |
| P17 | `/marketplace/ethical/access` | `frontend_web/landing_next/features/marketplace/ethical-workspace-v2.tsx (view=access) + workspace.tsx (EthicalAccessManager)` | 1440x1606 | built + screenshot-verified |
| P18 | `/marketplace/ethical/inventory` | `frontend_web/landing_next/features/marketplace/ethical-workspace-v2.tsx (view=inventory)` | 1440x802 | built + screenshot-verified |
| P19 | `/marketplace/ethical/listings` | `frontend_web/landing_next/features/marketplace/ethical-workspace-v2.tsx (view=listings)` | 1440x810 | built + screenshot-verified |
| P20 | `/marketplace/ethical/listings/new` | `frontend_web/landing_next/features/marketplace/ethical-workspace-v2.tsx (view=new)` | 1440x1204 | built + screenshot-verified |
| P21 | `/marketplace/ethical/transfers` | `frontend_web/landing_next/features/marketplace/ethical-workspace-v2.tsx (view=transfers) + workspace.tsx (TransferInbox)` | 1440x861 | built + screenshot-verified |
| P22 | `/hubs` | `frontend_web/landing_next/app/hubs/page.tsx` | 1440x1168 | built + screenshot-verified |
| P23 | `/hubs/:hub` | `frontend_web/landing_next/app/hubs/community-client.tsx (CommunityFeed)` | 1440x1459 | built + screenshot-verified |
| P24 | `/hubs/posts/:id` | `frontend_web/landing_next/app/hubs/community-client.tsx (PostView)` | 1440x1358 | built + screenshot-verified |
| P25 | `/blog` | `frontend_web/landing_next/app/(hub)/blog/page.tsx + (hub)/components/listing.tsx` | 1440x1329 | built + screenshot-verified |
| P26 | `/blog/:slug` | `frontend_web/landing_next/app/(hub)/components/article-detail.tsx` | 1440x811 | built + screenshot-verified |
| P27 | `/news` | `frontend_web/landing_next/app/(hub)/news/page.tsx + (hub)/components/listing.tsx` | 1440x1329 | built + screenshot-verified |
| P28 | `/news/:slug` | `frontend_web/landing_next/app/(hub)/components/article-detail.tsx` | 1440x811 | built + screenshot-verified |
| P29 | `/learning` | `frontend_web/landing_next/app/(public)/learning/page.tsx` | 1440x1577 | built + screenshot-verified |
| P30 | `/calculator` | `frontend_web/landing_next/features/paediatric-calculator/components/calculator.tsx + data/regimens.ts` | 1440x2004 | built + screenshot-verified |
| P33 | `/otp-verify` | `frontend_web/landing_next/migrated/pages/OTPVerify.tsx` | 1440x1177 | built + screenshot-verified |
| P34 | `/mobile-verify` | `frontend_web/landing_next/migrated/pages/MobileOTPVerify.tsx` | 1440x1179 | built + screenshot-verified |
| P35 | `/mobile-checkout-return` | `frontend_web/landing_next/migrated/pages/MobileCheckoutReturnPage.tsx` | 1440x876 | built + screenshot-verified |
| P36 | `/password-reset` | `frontend_web/landing_next/migrated/pages/PasswordResetRequestPage.tsx` | 1440x1009 | built + screenshot-verified |
| P37 | `/reset-password/:uid/:token` | `frontend_web/landing_next/migrated/pages/ResetPasswordPage.tsx` | 1440x1153 | built + screenshot-verified |
| P38 | `/terms-of-service` | `frontend_web/landing_next/migrated/pages/TermsOfServicePage.tsx (LegalDocumentShell)` | 1440x777 | built + screenshot-verified |
| P39 | `/privacy-policy` | `frontend_web/landing_next/migrated/pages/PrivacyPolicyPage.tsx + frontend_web/shared/InformationVisibility.tsx` | 1440x2175 | built + screenshot-verified |
| P40 | `/account-deletion` | `frontend_web/landing_next/migrated/pages/AccountDeletionPage.tsx + frontend_web/shared/AccountDeletionInformation.tsx` | 1440x1442 | built + screenshot-verified |
| P41 | `/contact` | `frontend_web/landing_next/migrated/pages/Contact.tsx` | 1440x1606 | built + screenshot-verified |
| P42 | `/content` | `frontend_web/landing_next/app/content/workspace.tsx` | 1440x1043 | built + screenshot-verified |
| P43 | `/content/invite/:token` | `frontend_web/landing_next/app/content/invite/[token]/accept.tsx` | 1440x1260 | built + screenshot-verified |
| P44 | `/share/qr` | `frontend_web/src/pages/ShareQrPage.tsx` | 1440x975 | built + screenshot-verified |
| P45 | `/membership/apply/:token` | `frontend_web/src/pages/MembershipApplyPage.tsx` | 1440x1435 | built + screenshot-verified |
| P46 | `/referee/questionnaire/:token` | `frontend_web/landing_next/shared/referees/RefereeRequest.tsx` | 1440x1305 | built + screenshot-verified |
| P47 | `/onboarding/referee-reject/:token` | `frontend_web/landing_next/shared/referees/RefereeRequest.tsx` | 1440x1045 | built + screenshot-verified |
| P48 | `/dashboard` | `frontend_web/landing_next/app/dashboard/page.tsx` | 1440x1000 | built + screenshot-verified |
| P49 | `*` | `frontend_web/landing_next/app/not-found.tsx` | 1440x880 | built + screenshot-verified |

### Web (62 screens)

| Screen | Route | Source file | Size | Status |
|---|---|---|---|---|
| W1 | `/dashboard/ratings` | `frontend_web/src/features/ratings/ReceivedRatingsPage.tsx` | 1440x1014 | built + structurally verified |
| W2 | `/dashboard/shift-reviews` | `frontend_web/src/features/ratings/ShiftCompletionReviewsPage.tsx` | 1440x682 | built + structurally verified |
| W3 | `/dashboard/team-cover` | `frontend_web/src/features/workforce/TeamCoverPage.tsx` | 1440x972 | built + structurally verified |
| W4 | `/dashboard/offer-requirements/:id` | `frontend_web/src/features/offers/OfferRequirements.tsx` | 1440x867 | built + structurally verified |
| W5 | `/dashboard/attendance` | `frontend_web/src/pages/attendance/WorkerAttendancePage.tsx` | 1440x1632 | built + updated to PR #283 + gated (Front Package, separate agents) |
| W6 | `/dashboard/attendance/reviews` | `frontend_web/src/pages/attendance/ManagerAttendanceReviewPage.tsx` | 1440x1312 | built + structurally verified |
| W7 | `/dashboard/booking-cancellations` | `frontend_web/src/features/cancellations/BookingCancellationsPage.tsx` | 1440x1114 | built + structurally verified |
| W8 | `/dashboard/booking-cancellation-referral` | `frontend_web/src/features/cancellations/ReplacementReferralPage.tsx` | 1440x489 | built + structurally verified |
| W9 | `/dashboard/booking-cancellation-invoice` | `frontend_web/src/features/cancellations/CancellationInvoicePage.tsx` | 1440x580 | built + structurally verified |
| W10 | `/dashboard/rewards/pills` | `frontend_web/src/pages/dashboard/sidebar/rewards/PillsPage.tsx` | 1440x980 | built + structurally verified |
| W11 | `/dashboard/alerts` | `frontend_web/src/pages/AlertsPage.tsx` | 1440x556 | built + structurally verified |
| W12 | `/dashboard/workforce/timesheets` | `frontend_web/src/features/workforce/TimesheetsPage.tsx` | 1440x1134 | built + structurally verified |
| W13 | `/dashboard/workforce/leave-balances` | `frontend_web/src/features/workforce/LeaveAdministrationPage.tsx` | 1440x788 | built + structurally verified |
| W14 | `/dashboard/workforce/leave` | `frontend_web/src/features/workforce/ManagerLeavePage.tsx` | 1440x1209 | built + updated to PR #283 + gated (Front Package, separate agents) |
| W15 | `/dashboard/workforce/settings` | `frontend_web/src/features/workforce/WorkforceSettingsPage.tsx` | 1440x921 | built + structurally verified |
| W16 | `/dashboard/my-hours` | `frontend_web/src/features/workforce/MyHoursPage.tsx` | 1440x1203 | built + structurally verified |
| W17 | `/dashboard/my-leave` | `frontend_web/src/features/workforce/MyLeavePage.tsx` | 1440x523 | built + structurally verified |
| W18 | `/dashboard/admin-invitations` | `frontend_web/src/pages/dashboard/sidebar/ManageMembershipsPage.tsx` | 1440x655 | built + structurally verified |
| W19 | `/dashboard/pharmacy-hub` | `frontend_web/src/pages/dashboard/sidebar/hub/HubPage.tsx` | 1440x778 | built + structurally verified |
| W20 | `/kiosk` | `frontend_web/src/pages/attendance/KioskPage.tsx` | 1440x1998 | built + structurally verified |
| W21 | `/kiosk-link` | `frontend_web/src/pages/attendance/KioskNoticeCode.tsx` | 1440x480 | built + structurally verified |
| W22 | `/attendance-pin` | `frontend_web/src/pages/attendance/KioskNoticeCode.tsx` | 1440x480 | built + structurally verified |
| W23 | `/dashboard/<role>/logout` | `frontend_web/src/pages/dashboard/sidebar/LogoutPage.tsx` | 1440x480 | built + structurally verified |
| W24 | `*` | `frontend_web/src/pages/NotFoundPage.tsx` | 1440x480 | built + structurally verified |
| W25 | `/dashboard/owner` | `frontend_web/src/pages/dashboard/sidebar/owner/OwnerOverviewContainer.tsx` | 1440x556 | built + structurally verified |
| W26 | `/dashboard/owner/onboarding` | `frontend_web/src/pages/onboarding/OwnerOnboarding.tsx` | 1440x1121 | built + structurally verified |
| W27 | `/dashboard/owner/manage-pharmacies` | `frontend_web/src/pages/dashboard/sidebar/PharmacyPage.tsx` | 1440x921 | built + structurally verified |
| W28 | `/dashboard/owner/manage-pharmacies/my-chain` | `frontend_web/src/pages/dashboard/sidebar/ChainPage.tsx` | 1440x480 | built + structurally verified |
| W29 | `/dashboard/owner/manage-pharmacies/roster` | `frontend_web/src/pages/dashboard/sidebar/RosterOwnerPage.tsx` | 1440x1254 | built + structurally verified |
| W30 | `/dashboard/owner/post-shift` | `frontend_web/src/pages/dashboard/sidebar/PostShiftPage.tsx` | 1440x5146 | built + structurally verified |
| W31 | `/dashboard/owner/shift-center/:section` | `frontend_web/src/pages/dashboard/shiftCenter/ShiftCenterPage.tsx` | 1440x737 | built + structurally verified |
| W32 | `/dashboard/owner/invoice` | `frontend_web/src/pages/dashboard/sidebar/Invoices/InvoiceManagePage.tsx` | 1440x480 | built + structurally verified |
| W33 | `/dashboard/owner/invoice/new` | `frontend_web/src/pages/dashboard/sidebar/Invoices/InvoiceGeneratePage.tsx` | 1440x480 | built + structurally verified |
| W34 | `/dashboard/owner/invoice/:id` | `frontend_web/src/pages/dashboard/sidebar/InvoiceDetailPage.tsx` | 1440x708 | built + structurally verified |
| W35 | `/dashboard/owner/shifts` | `frontend_web/src/pages/dashboard/sidebar/PublicShiftsPage.tsx` | 1440x3666 | built + updated to PR #283 + gated (Front Package, separate agents) |
| W36 | `/dashboard/owner/shifts/community` | `frontend_web/src/pages/dashboard/sidebar/CommunityShiftsPage.tsx` | 1440x3503 | built + updated to PR #283 + gated (Front Package, separate agents) |
| W37 | `/dashboard/owner/shifts/active` | `frontend_web/src/pages/dashboard/sidebar/ActiveShiftsPage/index.tsx` | 1440x976 | built + structurally verified |
| W38 | `/dashboard/owner/shifts/confirmed` | `frontend_web/src/pages/dashboard/sidebar/ConfirmedShiftsPage.tsx` | 1440x480 | built + structurally verified |
| W39 | `/dashboard/owner/shifts/history` | `frontend_web/src/pages/dashboard/sidebar/HistoryShiftsPage.tsx` | 1440x636 | built + structurally verified |
| W40 | `/dashboard/owner/shifts/:id` | `frontend_web/src/pages/dashboard/sidebar/PosterShiftDetailPage.tsx` | 1440x981 | built + structurally verified |
| W41 | `/dashboard/owner/interests` | `frontend_web/src/pages/dashboard/sidebar/TalentBoard/index.tsx` | 1440x836 | built + structurally verified |
| W42 | `/dashboard/owner/learning` | `frontend_web/src/pages/dashboard/sidebar/LearningMaterialsPage.tsx` | 1440x480 | built + structurally verified |
| W43 | `/dashboard/owner/chat` | `frontend_web/src/pages/dashboard/sidebar/chat/ChatPage.tsx` | 1440x1015 | built + structurally verified |
| W44 | `/dashboard/owner/calendar` | `frontend_web/src/pages/dashboard/sidebar/PharmacyCalendarPage.tsx` | 1440x730 | built + structurally verified |
| W45 | `/dashboard/organization` | `frontend_web/src/pages/dashboard/organization/OrganizationOverviewPage.tsx` | 1440x490 | built + structurally verified |
| W46 | `/dashboard/organization/invite` | `frontend_web/src/pages/dashboard/organization/InviteStaffPage.tsx` | 1440x965 | built + structurally verified |
| W47 | `/dashboard/admin/:pharmacyId` | `frontend_web/src/pages/dashboard/admin/AdminOverview.tsx` | 1440x522 | built + structurally verified |
| W48 | `/dashboard/admin/:pharmacyId/manage-pharmacies` | `frontend_web/src/pages/dashboard/admin/AdminManagePharmaciesPage.tsx` | 1440x523 | built + structurally verified |
| W49 | `/dashboard/pharmacist` | `frontend_web/src/pages/dashboard/sidebar/OverviewPageStaff.tsx` | 1440x490 | built + structurally verified |
| W50 | `/dashboard/pharmacist/onboarding` | `frontend_web/src/pages/onboarding/onboarding_pharmacist/PharmacistOnboardingV2Layout.tsx` | 1440x1136 | built + structurally verified |
| W51 | `/dashboard/pharmacist/shifts/confirmed` | `frontend_web/src/pages/dashboard/sidebar/MyConfirmedShiftsPage.tsx` | 1440x480 | built + structurally verified |
| W52 | `/dashboard/pharmacist/shifts/history` | `frontend_web/src/pages/dashboard/sidebar/MyHistoryShiftsPage.tsx` | 1440x480 | built + structurally verified |
| W53 | `/dashboard/pharmacist/shifts/:id` | `frontend_web/src/pages/dashboard/sidebar/WorkerShiftDetailPage.tsx` | 1440x489 | built + structurally verified |
| W54 | `/dashboard/pharmacist/shifts/roster` | `frontend_web/src/pages/dashboard/sidebar/RosterWorkerPage.tsx` | 1440x480 | built + structurally verified |
| W55 | `/dashboard/pharmacist/availability` | `frontend_web/src/pages/dashboard/sidebar/SetAvailabilityPage.tsx` | 1440x1159 | built + structurally verified |
| W56 | `/dashboard/pharmacist/memberships` | `frontend_web/src/pages/dashboard/sidebar/ManageMembershipsPage.tsx` | 1440x655 | built + structurally verified |
| W57 | `/dashboard/otherstaff/onboarding` | `frontend_web/src/pages/onboarding/onboarding_staff/OtherStaffOnboardingV2Layout.tsx` | 1440x1136 | built + structurally verified |
| W58 | `/dashboard/explorer/onboarding` | `frontend_web/src/pages/onboarding/ExplorerOnboarding.tsx` | 1440x870 | built + structurally verified |
| W59 | `/setup/owner/onboarding` | `frontend_web/src/pages/onboarding/OwnerOnboarding.tsx` | 1440x689 | built + structurally verified |
| W60 | `/setup/owner/pharmacies` | `frontend_web/src/pages/dashboard/sidebar/PharmacyPage.tsx` | 1440x523 | built + structurally verified |
| W61 | `/referee/questionnaire/:token` | `frontend_web/src/pages/onboarding/RefereeQuestionnairePage.tsx` | 1440x789 | built + structurally verified |
| W62 | `/onboarding/referee-reject/:token` | `frontend_web/src/pages/onboarding/RefereeRejectPage.tsx` | 1440x545 | built + structurally verified |

### Mobile (115 screens)

| Screen | Route | Source file | Size | Status |
|---|---|---|---|---|
| M1 | `/welcome` | `frontend_mobile/app/welcome.tsx` | 390x534 | built + structurally verified |
| M2 | `/login` | `frontend_mobile/app/login.tsx` | 390x696 | built + structurally verified |
| M3 | `/register` | `frontend_mobile/app/register.tsx` | 390x528 | built + structurally verified |
| M4 | `/forgot-password` | `frontend_mobile/app/forgot-password.tsx` | 390x456 | built + structurally verified |
| M5 | `/reset-password` | `frontend_mobile/app/reset-password.tsx` | 390x499 | built + structurally verified |
| M6 | `/verify-otp` | `frontend_mobile/app/verify-otp.tsx` | 390x418 | built + structurally verified |
| M7 | `/mobile-verify` | `frontend_mobile/app/mobile-verify.tsx` | 390x875 | built + structurally verified |
| M8 | `/contact` | `frontend_mobile/app/contact.tsx` | 390x739 | built + structurally verified |
| M9 | `/notifications` | `frontend_mobile/app/notifications.tsx` | 390x948 | built + structurally verified |
| M10 | `/access-denied` | `frontend_mobile/app/access-denied.tsx` | 390x404 | built + structurally verified |
| M11 | `/offline-changes` | `frontend_mobile/app/offline-changes.tsx` | 390x349 | built + structurally verified |
| M12 | `/personal-calendar` | `frontend_mobile/app/personal-calendar.tsx` | 390x370 | built + structurally verified |
| M13 | `/next-shifts` | `frontend_mobile/app/next-shifts.tsx` | 390x349 | built + structurally verified |
| M14 | `/my-roster` | `frontend_mobile/app/my-roster.tsx` | 390x973 | built + structurally verified |
| M15 | `/my-hours` | `frontend_mobile/app/my-hours.tsx` | 390x905 | built + structurally verified |
| M16 | `/my-leave` | `frontend_mobile/app/my-leave.tsx` | 390x559 | built + structurally verified |
| M17 | `/attendance-pin` | `frontend_mobile/app/attendance-pin.tsx` | 390x763 | built + structurally verified |
| M18 | `/kiosk-link` | `frontend_mobile/app/kiosk-link.tsx` | 390x407 | built + structurally verified |
| M19 | `/attendance` | `frontend_mobile/features/parity/attendance.tsx` | 390x826 | built + structurally verified |
| M20 | `/ratings` | `frontend_mobile/features/parity/trustRewards.tsx` | 390x380 | built + structurally verified |
| M21 | `/shift-reviews` | `frontend_mobile/app/shift-reviews.tsx` | 390x380 | built + structurally verified |
| M22 | `/team-cover` | `frontend_mobile/app/team-cover.tsx` | 390x485 | built + structurally verified |
| M23 | `/offer-requirements/[id]` | `frontend_mobile/app/offer-requirements/[id].tsx` | 390x428 | built + structurally verified |
| M24 | `/booking-cancellations` | `frontend_mobile/app/booking-cancellations/index.tsx` | 390x931 | built + structurally verified |
| M25 | `/admin-invitations` | `frontend_mobile/roles/shared/ManageMembershipsScreen.tsx` | 390x558 | built + structurally verified |
| M26 | `/app-preferences` | `frontend_mobile/app/app-preferences.tsx` | 390x370 | built + structurally verified |
| M27 | `/workforce-settings` | `frontend_mobile/app/workforce-settings.tsx` | 390x609 | built + structurally verified |
| M28 | `/workforce-timesheets` | `frontend_mobile/app/workforce-timesheets.tsx` | 390x960 | built + structurally verified |
| M29 | `/workforce/leave-balances` | `frontend_mobile/app/workforce/leave-balances.tsx` | 390x428 | built + structurally verified |
| M30 | `/workforce/leave-requests` | `frontend_mobile/app/workforce/leave-requests.tsx` | 390x620 | built + updated to PR #283 + gated (Front Package, separate agents) |
| M31 | `/workforce/award-preview` | `frontend_mobile/features/parity/workforce.tsx` | 390x370 | built + structurally verified |
| M32 | `/workforce/payroll-configuration` | `frontend_mobile/features/parity/workforce.tsx` | 390x351 | built + structurally verified |
| M33 | `/workforce/payroll-export` | `frontend_mobile/features/parity/workforce.tsx` | 390x370 | built + structurally verified |
| M34 | `/workforce/work-settings` | `frontend_mobile/features/parity/workforce.tsx` | 390x399 | built + structurally verified |
| M35 | `/workforce/employment-engagements` | `frontend_mobile/features/parity/workforce.tsx` | 390x636 | built + structurally verified |
| M36 | `/manager/roster` | `frontend_mobile/features/parity/roster.tsx` | 390x1239 | built + structurally verified |
| M37 | `/explore` | `frontend_mobile/app/explore/index.tsx` | 390x741 | built + structurally verified |
| M38 | `/explore/blog` | `frontend_mobile/app/explore/blog.tsx` | 390x281 | built + structurally verified |
| M39 | `/explore/news` | `frontend_mobile/app/explore/news.tsx` | 390x281 | built + structurally verified |
| M40 | `/explore/learning` | `frontend_mobile/app/explore/learning.tsx` | 390x281 | built + structurally verified |
| M41 | `/explore/article/[slug]` | `frontend_mobile/app/explore/article/[slug].tsx` | 390x281 | built + structurally verified |
| M42 | `/explore/hubs` | `frontend_mobile/app/explore/hubs/index.tsx` | 390x281 | built + structurally verified |
| M43 | `/explore/organization/[slug]` | `frontend_mobile/app/explore/organization/[slug].tsx` | 390x300 | built + structurally verified |
| M44 | `/explore/talent-board` | `frontend_mobile/app/explore/talent-board.tsx` | 390x499 | built + structurally verified |
| M45 | `/marketplace` | `frontend_mobile/features/parity/marketplace.tsx` | 390x846 | built + structurally verified |
| M46 | `/marketplace/items/[id]` | `frontend_mobile/features/parity/marketplace.tsx` | 390x501 | built + structurally verified |
| M47 | `/marketplace/mine` | `frontend_mobile/features/parity/marketplace.tsx` | 390x432 | built + structurally verified |
| M48 | `/marketplace/exchanges` | `frontend_mobile/features/parity/marketplace.tsx` | 390x382 | built + structurally verified |
| M49 | `/marketplace/new` | `frontend_mobile/features/parity/marketplace.tsx` | 390x899 | built + structurally verified |
| M50 | `/marketplace/ethical/access` | `frontend_mobile/features/parity/ethicalMarketplace.tsx` | 390x793 | built + structurally verified |
| M51 | `/marketplace/ethical/inventory` | `frontend_mobile/features/parity/ethicalMarketplace.tsx` | 390x941 | built + structurally verified |
| M52 | `/marketplace/ethical/listings` | `frontend_mobile/features/parity/ethicalMarketplace.tsx` | 390x518 | built + structurally verified |
| M53 | `/marketplace/ethical/transfers` | `frontend_mobile/features/parity/ethicalMarketplace.tsx` | 390x933 | built + structurally verified |
| M54 | `/finance` | `frontend_mobile/features/parity/finance.tsx` | 390x310 | built + structurally verified |
| M55 | `/finance/bas` | `frontend_mobile/features/parity/finance.tsx` | 390x321 | built + structurally verified |
| M56 | `/finance/customers` | `frontend_mobile/features/parity/finance.tsx` | 390x449 | built + structurally verified |
| M57 | `/finance/expenses` | `frontend_mobile/features/parity/finance.tsx` | 390x483 | built + structurally verified |
| M58 | `/finance/invoices/[id]/history, …/payment` | `frontend_mobile/features/parity/finance.tsx` | 390x531 | built + structurally verified |
| M59 | `/finance/items` | `frontend_mobile/features/parity/finance.tsx` | 390x401 | built + structurally verified |
| M60 | `/finance/receipts/[id]` | `frontend_mobile/features/parity/finance.tsx` | 390x281 | built + structurally verified |
| M61 | `/finance/received` | `frontend_mobile/features/parity/finance.tsx` | 390x403 | built + structurally verified |
| M62 | `/rewards/pills` | `frontend_mobile/features/parity/trustRewards.tsx` | 390x816 | built + structurally verified |
| M63 | `/settings/mobile` | `frontend_mobile/app/settings/mobile.tsx` | 390x1039 | built + structurally verified |
| M64 | `/share/saved` | `frontend_mobile/app/share/saved.tsx` | 390x312 | built + structurally verified |
| M65 | `/share/scan` | `frontend_mobile/app/share/scan.tsx` | 390x379 | built + structurally verified |
| M66 | `/share/worker` | `frontend_mobile/app/share/worker.tsx` | 390x329 | built + structurally verified |
| M67 | `/membership/apply/[token]` | `frontend_mobile/roles/shared/memberships/MagicMembershipApplyScreen.tsx` | 390x340 | built + structurally verified |
| M68 | `/referee/questionnaire/[token]` | `frontend_mobile/app/referee/questionnaire/[token].tsx` | 390x300 | built + structurally verified |
| M69 | `/onboarding/referee-reject/[token]` | `frontend_mobile/app/onboarding/referee-reject/[token].tsx` | 390x281 | built + structurally verified |
| M70 | `/profile/network` | `frontend_mobile/features/profileQr/ProfileNetworkingScreen.tsx` | 390x396 | built + structurally verified |
| M71 | `/profile/ratings` | `frontend_mobile/features/parity/trustRewards.tsx` | 390x617 | built + structurally verified |
| M72 | `/setup/owner/onboarding` | `frontend_mobile/roles/owner/setup-onboarding.tsx` | 390x321 | built + structurally verified |
| M73 | `/setup/owner/pharmacies` | `frontend_mobile/roles/owner/setup-pharmacy.tsx` | 390x281 | built + structurally verified |
| M74 | `+not-found` | `frontend_mobile/app/+not-found.tsx` | 390x359 | built + structurally verified |
| M75 | `/owner/dashboard` | `frontend_mobile/roles/owner/dashboard.tsx` | 390x562 | built + structurally verified |
| M76 | `/owner/profile` | `frontend_mobile/roles/owner/profile.tsx` | 390x349 | built + structurally verified |
| M77 | `/owner/pharmacies` | `frontend_mobile/roles/owner/pharmacies/index.tsx` | 390x534 | built + structurally verified |
| M78 | `/owner/chain` | `frontend_mobile/roles/owner/chain/ChainScreen.tsx` | 390x370 | built + structurally verified |
| M79 | `/owner/staff` | `frontend_mobile/roles/owner/staff/index.tsx` | 390x349 | built + structurally verified |
| M80 | `/owner/locums` | `frontend_mobile/roles/owner/locums/index.tsx` | 390x349 | built + structurally verified |
| M81 | `/owner/subscription-seats` | `frontend_mobile/roles/owner/subscription-seats.tsx` | 390x548 | built + structurally verified |
| M82 | `/owner/onboarding` | `frontend_mobile/roles/owner/onboarding/step1.tsx` | 390x302 | built + structurally verified |
| M83 | `/owner/post-shift` | `frontend_mobile/roles/shared/shifts/PostShiftScreen.tsx` | 390x3273 | built + structurally verified |
| M84 | `/owner/more` | `frontend_mobile/app/owner/more.tsx` | 390x970 | built + structurally verified |
| M85 | `/organization/dashboard` | `frontend_mobile/roles/organization/dashboard.tsx` | 390x370 | built + structurally verified |
| M86 | `/organization/profile` | `frontend_mobile/roles/organization/profile.tsx` | 390x420 | built + structurally verified |
| M87 | `/organization/invite` | `frontend_mobile/roles/organization/invite.tsx` | 390x397 | built + structurally verified |
| M88 | `/organization/pharmacies` | `frontend_mobile/app/organization/pharmacies/index.tsx` | 390x368 | built + structurally verified |
| M89 | `/organization/profile?billing=1` | `frontend_mobile/roles/organization/billing.tsx` | 390x461 | built + structurally verified |
| M90 | `/organization/more` | `frontend_mobile/app/organization/more.tsx` | 390x389 | built + structurally verified |
| M91 | `/admin` | `frontend_mobile/app/admin/index.tsx` | 390x995 | built + structurally verified |
| M92 | `/admin/pharmacies` | `frontend_mobile/app/admin/pharmacies/index.tsx` | 390x370 | built + structurally verified |
| M93 | `/admin/more` | `frontend_mobile/app/admin/more.tsx` | 390x389 | built + structurally verified |
| M94 | `/pharmacist/dashboard, /otherstaff/dashboard` | `frontend_mobile/roles/shared/dashboard/WorkerHome.tsx` | 390x995 | built + structurally verified |
| M95 | `/pharmacist/profile` | `frontend_mobile/roles/pharmacist/profile.tsx` | 390x754 | built + structurally verified |
| M96 | `/otherstaff/profile` | `frontend_mobile/roles/otherstaff/profile.tsx` | 390x826 | built + structurally verified |
| M97 | `/pharmacist/availability` | `frontend_mobile/roles/shared/availability/SetAvailabilityScreen.tsx` | 390x740 | built + structurally verified |
| M98 | `/pharmacist/publish-availability` | `frontend_mobile/roles/pharmacist/publish-availability.tsx` | 390x389 | built + structurally verified |
| M99 | `/pharmacist/roster` | `frontend_mobile/app/pharmacist/roster.tsx` | 390x370 | built + structurally verified |
| M100 | `/pharmacist/interests` | `frontend_mobile/roles/pharmacist/interests.tsx` | 390x368 | built + structurally verified |
| M101 | `/pharmacist/learning` | `frontend_mobile/roles/pharmacist/learning.tsx` | 390x370 | built + structurally verified |
| M102 | `/pharmacist/more` | `frontend_mobile/app/pharmacist/more.tsx` | 390x427 | built + structurally verified |
| M103 | `/explorer/dashboard` | `frontend_mobile/roles/explorer/dashboard.tsx` | 390x809 | built + structurally verified |
| M104 | `/explorer/profile` | `frontend_mobile/roles/explorer/profile.tsx` | 390x610 | built + structurally verified |
| M105 | `/explorer/more` | `frontend_mobile/app/explorer/more.tsx` | 390x389 | built + structurally verified |
| M106 | `/owner/shifts` | `frontend_mobile/roles/shared/shifts/ShiftsScreen.tsx` | 390x6151 | built + updated to PR #283 + gated (Front Package, separate agents) |
| M107 | `/<role>/calendar` | `frontend_mobile/roles/shared/calendar/index.tsx` | 390x370 | built + structurally verified |
| M108 | `/<role>/chat` | `frontend_mobile/roles/shared/chat/ChatPage.tsx` | 390x370 | built + structurally verified |
| M109 | `/<role>/hub` | `frontend_mobile/roles/shared/hub/HubScreen.tsx` | 390x370 | built + structurally verified |
| M110 | `/<role>/invoice` | `frontend_mobile/roles/shared/invoices/InvoiceList.tsx` | 390x849 | built + updated to PR #283 + gated (Front Package, separate agents) |
| M111 | `/owner/pills` | `frontend_mobile/roles/shared/pills/PillsScreen.tsx` | 390x389 | built + structurally verified |
| M112 | `/profile/ratings/history` | `frontend_mobile/app/profile/ratings/history.tsx` | 390x600 | built + screenshot-verified |
| M113 | `/my-hours/[id]` | `frontend_mobile/app/my-hours/[id].tsx` | 390x2612 | built + screenshot-verified |
| M114 | `/otherstaff/more` | `frontend_mobile/app/otherstaff/more.tsx` | 390x1327 | built + screenshot-verified |
| M115 | `/attendance/location` | `frontend_mobile/app/attendance/location.tsx` | 390x2091 | built + screenshot-verified |

## 9. Evidence index

- State: `state-wave3.json` (per-screen records + `fullPass` record), `locked-head.json` (`8f25af2c`), `state-foundation.json` (collections correction §corrections2026-12-02), `state-library.json`.
- Notes: `NOTES-for-review.md` §5–§7.
- Deltas: `full-pass/delta-567ff208.md`, `delta-f74eaa08.md`, `delta-ae7c5175.md`, `delta-8f25af2c.md`.
- Reviews (23 reports): `full-pass/review-*.md` (public/web/mobile-A/mobile-B × design/uiux/copy/ux/marketer + assets + backend + security).
- Senior reviews: `full-pass/senior-frontend-{public,web,mobile-a,mobile-b}.md`.
- Fixers: `full-pass/fix-{public,web,mobile-a,mobile-b}.md`, `fix-assets.md`, `fix-reverify-fails.md`, `tip3-update-web.md`, `tip3-update-mobile.md`, `tip2-update-*.md`, `build-missing-screens.md`, `rework-m112-ratings-history.md`.
- Re-verification: `full-pass/reverify-sweep.md` (screenshots in `reverify-shots/`); probe scripts `reverify-g5-pub.js`, `reverify-g6-mob.js` ready for the owed Groups 5–6.
- Count verification: `full-pass/count-live-pub.js`, `count-live-dash.js` (+ `.out` files).
- Black-fill audit + repair: `full-pass/black-fill-audit.md`, `repair-black-fill-{web,mobile-a,mobile-b}.md`.
