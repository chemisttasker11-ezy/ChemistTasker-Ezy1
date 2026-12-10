# ChemistTasker Figma Build — Manifest: PUBLIC file

- **Repo:** `chemisttasker11-ezy/ChemistTasker-Ezy1`
- **Build head (PR #281):** `3b33d6a6154ca0e4a10f70ac6431d2f306fec53c`
- **Baseline inventory compared against:** `~/workspace/chemisttasker-code-inventory.md` (main head `1f00f6b4`, 21 Nov 2026)
- **Scope:** PUBLIC Figma file only — the Next.js public site (`frontend_web/landing_next/`, `publicTheme`). No Figma work was done. No GitHub PR was merged, closed or commented on. GitHub was read-only.
- **Auth state key:** `public` = logged-out, no account needed to view. `public + login to act` = viewable logged-out, action needs an account. `logged-in` = needs a signed-in account. `token/invite` = reached via a link/token, no prior account needed to view.
- **Staging key:** `Verified live 1 Dec 2026` = staging fact supplied with this task (not re-checked). `Not verified on staging` = no staging equivalent was supplied for this screen — build it from code, do not assume a capture exists.

## Design source of truth for this file

- Theme: `frontend_web/landing_next/public/theme.ts` (`publicTheme`), verified unchanged at the #281 head (same SHA as at `1f00f6b4`).
- Palette: primary violet `#5222B8` (dark `#40168F`, light `#EFE7FF`), secondary magenta `#D600C8` (dark `#A60B9C`, light `#FDE7F5`), info blue `#008DDB`, success `#138A5B`, warning `#B86B00`, error `#C9364A`, background `#F7F9FC`, paper `#FFFFFF`, text `#06123A` / `#5E6B8D`, divider `#E5ECF7`.
- Shape: borderRadius 16; `MuiCard` 22 with `1px solid #E5ECF7`; `MuiButton` radius 12, min-height 44, focus outline `3px solid #00BDD2`; `MuiChip` radius 999.
- Type: body Inter; headings Outfit 600 (h1 letterSpacing `-0.04em`, lineHeight 1.05); buttons `textTransform: none`, weight 800.
- Brand tokens in code (`shared-core/src/constants/brandIdentity.ts`): navy `#06214A`, violet `#5222B8`, magenta `#D600C8`, cyan `#00BDD2`, blue `#008DDB`.
- **Brand decision note (Eslam, 2026-12-01, decided after the inventory was written):** Figma uses Inter + Outfit (the code fonts), the **logo-pixel token values** `#021F4C / #421CAD / #CD06BA / #01C2D9 / #028DE0` (not the code values above), and the Set A navy look. The code still carries the code values — the manifest quotes code values as the *code* source and flags the Figma decision where it matters; do not silently swap numbers in copy.
- Header logo in code: `/assets/calculator-wordmark.png` (`public/header.tsx`). Official logo asset: `frontend_web/landing_next/public/assets/official-logo.png`.
- Global header nav (every public page, `public/header.tsx`): primary — "The platform" `/#features`, "Who it's for" `/#workspaces`, "How it works" `/#how-it-works`, "Pricing" `/pricing`; Resources dropdown — "Find shifts" `/shifts/public-board`, "Find talent" `/talent/public-board`, "Marketplace" `/marketplace`, "Add marketplace item" `/marketplace/new`, "Community" `/hubs`, "Learning" `/learning`, "Blog" `/blog`, "News" `/news`, "Calculator" `/calculator`, "Organisation plans" `/pricing/organization`, "Contact" `/contact`. On referee routes the header collapses to a "Need help?" link to `/contact`.

## Verification against the #281 head (what changed vs the 1f00f6b4 inventory)

- **Unchanged (identical file SHAs at both heads):** `app/landing-page.tsx`, `app/(public)/pricing/page.tsx`, `app/(public)/shifts/public-board/page.tsx`, `app/(public)/talent/public-board/page.tsx`, `app/(public)/login/page.tsx`, `public/routes.ts`, `public/theme.ts`. The home page, pricing shell, both boards and login are byte-identical to the inventory head.
- **Changed:** `app/dashboard/page.tsx` grew 868 → 1,238 bytes (DashboardGate copy/behaviour changed — see screen 48).
- **Added routes (new route folders at the #281 head, absent at `1f00f6b4`):** `/marketplace/transfers` (`app/(public)/marketplace/transfers/page.tsx`) and `/marketplace/catalogue` (`app/(public)/marketplace/catalogue/page.tsx`). Nothing else new; no public route was removed.
- **Present at both heads but not enumerated in the inventory:** `/organization/:slug`, `/onboarding/referee-reject/:token`, `/marketplace/items/:id/:slug`, the ethical-marketplace sub-routes, `app/not-found.tsx`. They are included here; they are not new in #281.
- **Divergence warning — Next "migrated" copies vs Vite originals (same head):** the Next public site renders Vite pages through `public/runtime.tsx` from `landing_next/migrated/pages/`, and those copies have diverged from `frontend_web/src/pages/`. `PricingPage`: Vite 22,625 bytes vs migrated 11,425 bytes (migrated is a rewritten, simpler page — different layout/imports, same prices). `PublicJobBoardPage`: Vite 16,029 vs migrated 17,517 bytes (different title/meta and auth handling). `PublicTalentBoardPage`: Vite 3,419 vs migrated 4,732 bytes (migrated adds auth-gated availability and a different share image). **Figma builds from the Next/migrated versions** (they are what the public site serves); do not copy the Vite originals for these screens. The Dashboard + Mobile manifest must note the same divergence from the other side.
- **Pricing shorthand correction:** the brief's "$30 per locum shift filled" is a simplification. The code price is a per-day schedule in `shared-core/src/domains/billing/locumPricing.ts` (verbatim below, screen 6). The "$80/job" is "AUD80 upfront per advertised part-time or full-time vacancy". There is no "no fee if unfilled" line in the pricing code — instead: "Internal staff-only recruitment is free. An unsuccessful external recruitment search is not automatically refundable." Do not put "no fee if unfilled" in Figma copy.

---

## 1. Home — `/`

- **Source:** `frontend_web/landing_next/app/page.tsx` (161-byte shell) → `frontend_web/landing_next/app/landing-page.tsx` (20,456 bytes) via `features/home/home-router.tsx`. Layout/title in `app/layout.tsx`: "Locum pharmacist shifts & pharmacy staffing | ChemistTasker", canonical `https://chemisttasker.com.au`.
- **Headline + key real copy (verbatim):**
  - H1: "Locum shifts. / Pharmacy teams. / Better together."
  - Sub: "Find pharmacy work, discover talent and keep availability, teams and everyday workforce admin connected in one pharmacy-focused platform."
  - Persona chips: "Owner", "Pharmacist", "Pharmacy team", "New to pharmacy".
  - Board showcase eyebrow: "THE MARKETPLACE, BEFORE YOU SIGN IN" — H2: "Jobs and talent should be easy to inspect." — "Two clear public entry points keep discovery simple, while the dashboard handles the operational work behind each match."
  - Shift card: "Find pharmacy work around the life you actually have." / "Browse opportunities with the details needed to decide whether a shift is worth opening." Filters shown: "Location", "Date", "Role". CTA: "Explore shifts".
  - Talent card: "Find pharmacy people, not another pile of CVs." / "Move from talent discovery into the ChemistTasker workflow without disconnecting the person from the shift." Filters shown: "Profession", "Location", "Availability". CTA: "Explore talent".
  - Workspaces H2: "See what ChemistTasker adds to your working day." (persona rail: Owner / Pharmacist / Pharmacy team / New to pharmacy, each with steps; team photo `/assets/personas/pharmacy-team.png`).
  - Features eyebrow: "LESS JUGGLING. MORE CONNECTION." — H2: "Everything your workforce needs. / Finally, in one place." — "From filling a shift to keeping your team in the loop. / Make room for a more organised working day." Feature cards: "A calmer calendar." / "Keep tasks, events and your pharmacy's day-to-day plans in one place." · "Availability, aligned." / "Publish availability and plan coverage around your team's real capacity." · "The right shift. The right fit." / "Post opportunities or explore shifts by location, timing and preferences." · "Your team, connected." / "Bring pharmacy owners, pharmacists and other staff into a shared workspace." · "Conversations with context." / "Keep chat, announcements and team updates together in Pharmacy Hub." · "Less invoice admin." / "Create and manage shift invoices with the details already close at hand." Clinical utility card: "Children's dose calculator" / "Oral anti-infectives · Source-linked doses".
  - How it works eyebrow: "A LITTLE MORE ORDER. A LOT MORE EASE." — H2: "Make space for / a smoother day." Checklist: "Plan tasks and events in a shared calendar", "Stay across availability and coverage", "Keep updates close to the work". Calendar demo: "The day ahead", "Monday, 7 September", tasks "Opening checklist" (Done), "Team handover" (Upcoming), "Stock review" (Upcoming); footer: "A shared plan. A connected team."
  - Mobile app: H2: "Take ChemistTasker with you" / "Get faster shift updates, easier scheduling and your pharmacy workflow wherever the day takes you." Store links: Google Play `com.chemisttasker.app`, App Store id `6759088580` (`public/routes.ts`).
  - Community eyebrow: "MORE THAN A ROSTER" — H2: "Good teams stay / in the loop." — "Learn with the wider pharmacy community in six public hubs. Keep your own pharmacy's updates and internal staff discussions in private team spaces." Chips: "Team chat", "Announcements", "Community polls", "Talent Hub". Photos: `/assets/pharmacist-mina.jpg`, `/assets/pharmacist-rahul.jpg`. Pill: "A real sense of connection."
  - FAQ eyebrow: "A FEW THINGS YOU MIGHT BE WONDERING" — H2: "Let's clear things up." — "Getting started should feel simple."
  - Final CTA eyebrow: "YOUR NEXT CHAPTER STARTS HERE" — H2: "A more connected pharmacy. / A better working day." — "Bring your people and your plans together with ChemistTasker." Button: "Explore your workspace" (logged-out) / "Open my dashboard" (logged-in).
  - Footer: "The people behind every pharmacy. / The platform bringing them together." — "People. Pharmacy. Possibility." — "Made for Australian pharmacies." — "© {year} ChemistTasker. All rights reserved."
- **Key components/sections:** PublicHeader + PublicFooter; hero (copy left, visual right); public-board showcase (2 cards); persona/workspaces rail; 6-card feature grid + calculator card; how-it-works + calendar demo; mobile-app promo; community section; JournalTeaser; FAQ accordion; final CTA.
- **Auth state:** public (logged-out). Signed-in users see "Open my dashboard" CTA and workspace routing.
- **Live on staging:** **Verified live 1 Dec 2026** — headline "Locum shifts. Pharmacy teams. Better together."

## 2. Public shifts board — `/shifts/public-board`

- **Source:** `frontend_web/landing_next/app/(public)/shifts/public-board/page.tsx` (797 bytes) → `PublicHero` + `PublicEntry page="PublicJobBoardPage"` → `frontend_web/landing_next/migrated/pages/PublicJobBoardPage.tsx` (17,517 bytes).
- **Headline + key real copy (verbatim):**
  - Hero H1: "Locum pharmacist shifts & pharmacy jobs" — "Browse locum pharmacist shifts and pharmacy jobs in Australia. Explore opportunities by location, dates and work type, then apply with your ChemistTasker account." Hero eyebrow: "PEOPLE. PHARMACY. POSSIBILITY." Board art label: "Your next chapter starts here." / "Find your people. Find your fit." Skill badges shown: VACCINATION, COMPOUNDING, FRED. Art photo: `/assets/pharmacist-rahul.jpg`.
  - In-app panel: "Browse first. Apply when ready." Dialog: "Log in to apply" / "You need an account to apply or send a counter offer." Guard copy: "Verify your profile (email and mobile, plus AHPRA for pharmacists and interns) before applying for public shifts."
- **Key components/sections:** PublicHero (board variant); filter bar (search, city/location, dates, role, employment type, minimum hourly rate, next-24-hours); shift cards (pharmacy, suburb/state, date/time slots, hourly rate range or fixed rate, role, apply / apply-to-slot / counter-offer actions); pagination; login dialog.
- **Auth state:** public + login to act (browse logged-out; apply/counter-offer needs a signed-in, verified account).
- **Live on staging:** **Verified live 1 Dec 2026** — 1 shift (Scarborough QLD pharmacist, $60–70/hr).

## 3. Public talent board — `/talent/public-board`

- **Source:** `frontend_web/landing_next/app/(public)/talent/public-board/page.tsx` (632 bytes) → `PublicHero` + `PublicEntry page="PublicTalentBoardPage"` → `frontend_web/landing_next/migrated/pages/PublicTalentBoardPage.tsx` (4,732 bytes).
- **Headline + key real copy (verbatim):**
  - Hero H1: "Good people. Great possibilities." — "Discover pharmacy professionals, explore their skills and find your next connection." Board art label: "Skills that make a difference." / "Find your people. Find your fit." Art photo: `/assets/pharmacist-mina.jpg`.
  - In-app panel: "Browse before you connect" / "Compare published roles, skills and locations. Sign in when you are ready to connect." Buttons: "Create account", "Log in". Gated copy: "Log in to view availability", "You need an account to view candidate availability and request bookings.", "Sign in to save cards privately and find them again from your saved cards filter."
- **Key components/sections:** PublicHero (board variant); talent cards (published role, skills, broad location); saved-cards filter (signed-in); login dialog.
- **Auth state:** public + login to act (browse logged-out; availability, saving and booking requests need sign-in).
- **Live on staging:** **Verified live 1 Dec 2026** — 4 profiles.

## 4. Shared shift — `/shifts/link`

- **Source:** `frontend_web/landing_next/app/(public)/shifts/link/page.tsx` (368 bytes) → `PublicEntry page="SharedShiftLandingPage"` → `frontend_web/landing_next/migrated/pages/SharedShiftLandingPage.tsx` (16,227 bytes). Also exists in Vite (`frontend_web/src/main.tsx`, `shifts/link` → `SharedShiftLandingPage`); Figma builds the Next copy once.
- **Headline + key real copy (verbatim):** Page title: "Shared shift opportunity | ChemistTasker" — "View the shared shift details and take your next step." In-app: role heading is dynamic (the shift's role); "You can review the full shared opportunity here. Sign in or create an account when you are ready to apply." (signed-in variant: "The shared opportunity remains available to review here.") Button: "Sign in to view". Closed state: "This shift doesn't accept candidates anymore."
- **Key components/sections:** Shared-shift detail (role, pharmacy, slots, rate) reached from a link/QR; sign-in gate; apply flow.
- **Auth state:** public + login to act (details viewable; applying needs sign-in).
- **Live on staging:** Not verified on staging — build from code.

## 5. Public organisation profile — `/organization/:slug`

- **Source:** `frontend_web/landing_next/app/(public)/organization/[slug]/page.tsx` (392 bytes) → `PublicEntry page="PublicOrganizationPage"` → `frontend_web/landing_next/migrated/pages/PublicOrganizationPage.tsx` (7,454 bytes). Also exists in Vite (`organization/:slug`); Figma builds the Next copy once.
- **Headline + key real copy (verbatim):** Page title: "Pharmacy organisation | ChemistTasker" — "Explore a public pharmacy organisation profile and its ChemistTasker opportunities." In-app: H1 is the organisation's name (dynamic); sections "About {org.name}" and "Looking for work?".
- **Key components/sections:** Organisation hero (name, branding), about block, open opportunities / shifts list, link into boards.
- **Auth state:** public (viewable logged-out).
- **Live on staging:** Not verified on staging — build from code.

## 6. Pricing — `/pricing`

- **Source:** `frontend_web/landing_next/app/(public)/pricing/page.tsx` (567 bytes) → `PublicHero` + `PublicEntry page="PricingPage"` → `frontend_web/landing_next/migrated/pages/PricingPage.tsx` (11,425 bytes). Also exists in Vite (`frontend_web/src/pages/PricingPage.tsx`, 22,625 bytes — a different, larger page; see divergence warning above). Figma builds the Next/migrated version.
- **Headline + key real copy (verbatim):**
  - Hero: "A little clarity. A better plan." — "Explore the pricing options for your pharmacy and choose the right fit."
  - Section: chip "Simple choices"; H2: "Choose how your pharmacy uses ChemistTasker." — "Start without a monthly subscription, reduce public shift fulfillment fees with an owner subscription, or talk to us about an organisation rollout. Pharmacy staff use ChemistTasker for free."
  - **Pay as you go** — "For occasional shift coverage." — "$0 / month". Fees (from `shared-core/src/domains/billing/locumPricing.ts`): "Locum booking fee per worker on one post: AUD $30 for one day, $50 for two days, then $20 for each additional unique day." — "AUD80 upfront per advertised part-time or full-time vacancy. Includes 30 days from first publication and no later successful-hire platform fee." — "Internal staff-only recruitment is free. An unsuccessful external recruitment search is not automatically refundable." Button: "Get started" (logged-out) / "Open my dashboard" (signed-in).
  - **Owner subscription** — chip "Best for active pharmacies" — "Lower public shift fulfillment fees." — "$30 / month". "Connect up to 5 internal staff per pharmacy", "$5 per additional staff member". Subscriber fee: "Subscribers pay 50% of the standard locum booking fee: AUD $15 for one day, $25 for two days, then $10 for each additional unique day, per worker on one post." — "AUD40 upfront per advertised permanent vacancy, with 30 days of advertising and no later successful-hire platform fee." — "Split offers for the same worker are combined. Later bookings charge only the additional days at the then-current standard or subscriber rate. Earlier purchases keep their original price. Worker pay is separate." Button: "Subscribe & save" / "Manage subscription".
  - **Organisation** — "For multi-pharmacy operating models." — "Talk to us". Features: "Centralized pharmacy management across one organization", "Invite and coordinate multiple admins and internal teams", "Organization shift operations, chat, and pharmacy hub workflows". Button: "Organisation pricing".
  - Cancellation panel (dark navy): "Cancellation after a shift is filled" — "The current ChemistTasker cancellation rules apply after a shift has been filled and confirmed." — "20%" / "Within 24 hours" / "Of the total shift wage if cancelled within 24 hours of the shift start time." — "10%" / "Between 24 and 72 hours" / "Of the total shift wage if cancelled between 24 and 72 hours of the shift start time."
- **Key components/sections:** PublicHero; 3 pricing cards (PAYG / Owner highlighted with violet border / Organisation); cancellation-rules panel.
- **Auth state:** public (viewable logged-out; subscribe/manage actions need sign-in).
- **Live on staging:** **Verified live 1 Dec 2026** — PAYG $0/month, $30/shift schedule, $80/job; Owner subscription $30/month, 50% off ($15/$40); Organisation "Talk to us". (Per-day fee schedule in code — see correction note above — is the authoritative wording.)

## 7. Organisation pricing — `/pricing/organization`

- **Source:** `frontend_web/landing_next/app/(public)/pricing/organization/page.tsx` (570 bytes) → `PublicHero` + `PublicEntry page="OrganizationPricingPage"` → `frontend_web/landing_next/migrated/pages/OrganizationPricingPage.tsx` (6,540 bytes). Also exists in Vite; Figma builds the Next copy once.
- **Headline + key real copy (verbatim):**
  - Hero: "Your organisation. Connected." — "Bring your pharmacies, people and everyday operations together."
  - H2: "A larger pharmacy network needs a clearer operating model." — "If your organisation manages multiple pharmacies, multiple admins or a larger staffing rollout, tell us how you operate. We will tailor the commercial setup around the product capabilities already available to your organisation." Buttons: "Ask about organisation pricing", "Compare standard plans".
  - "What determines the plan?" — "Organisation pricing is intentionally enquiry-based. The current page does not invent a per-store enterprise price: structure, pharmacy count, admin access, rollout needs and support requirements all affect the setup."
  - Enquiry form: "Ask about organisation pricing" — "Tell us more about your organisation, the pharmacies you manage and the support or rollout you need. We will get back to you after the request is successfully submitted." Default subject: "Organization pricing inquiry". Submit: "Send enquiry".
- **Key components/sections:** PublicHero; gradient hero panel (navy → violet → magenta); 3 feature-group cards; "What determines the plan?" explainer; contact/enquiry form (`PublicContactFormSection`).
- **Auth state:** public (enquiry form works logged-out; pre-fills name/email when signed in).
- **Live on staging:** Not verified on staging — build from code.

## 8. Marketplace — `/marketplace`

- **Source:** `frontend_web/landing_next/app/(public)/marketplace/page.tsx` (4,938 bytes; native Next page, not a migrated Vite page) + `marketplace-catalogue.tsx` (7,832 bytes). Also exists in Vite routing only as a redirect target; the Next page is canonical.
- **Headline + key real copy (verbatim):**
  - Eyebrow: "CHEMISTTASKER MARKETPLACE" — H1: "Useful gear. Passed on." — "Buy, swap or pass on approved work items across Australia's pharmacy community." Buttons: "Add item", "Browse listings". Links: "My listings", "My exchanges", "Internal transfers". Hero note: "Sell. Swap. Free. Give useful items another working life." Hero image: `/assets/marketplace/marketplace-hero.png` (alt: "White pharmacy coat, reference book, calculator, work bag and stationery arranged on a pharmacy workroom table").
  - "Made for pharmacy work." — "Every category is policy-controlled. Medicines and restricted clinical goods never appear in the public catalogue."
  - "Public to browse. Verified to trade." — "Listings show an approved role and broad location only. The Add item pathway only offers categories the verified seller role may list." Trade modes: "Sell — Agree on a price", "Swap — Propose an exchange", "Free — Pass it forward".
  - Ethical strip: "PRIVATE ETHICAL EXCHANGE" — "Medicine exchange stays private." — "No medicine names, images, prices or stock appear here. Eligible owners and explicitly authorised pharmacy admins enter through a separate permission-gated service." Links: "How access works", "Check private access".
- **Key components/sections:** Marketplace hero (copy + image); category grid (policy-controlled categories); public catalogue (`MarketplaceCatalogue`); trust section (workwear photo `/assets/marketplace/pharmacy-workwear-reference.jpg`); ethical-exchange strip.
- **Auth state:** public + login to act (browse logged-out; listing, enquiring and trading need a verified signed-in account).
- **Live on staging:** Not verified on staging — build from code.

## 9. Add marketplace item — `/marketplace/new`

- **Source:** `frontend_web/landing_next/app/(public)/marketplace/new/page.tsx` (276 bytes) → `features/marketplace/add-item-wizard.tsx` (39,408 bytes). Title: "Add an item | ChemistTasker Marketplace" (noindex).
- **Headline + key real copy (verbatim):** Signed-out state H1: "Sign in to add an item". Step titles in `STEP_TITLES` (wizard steps — title, category, details, photos, delivery, review). End states: "Listing published", "Draft created". Unavailable state: "Marketplace unavailable".
- **Key components/sections:** Multi-step Add Item wizard (category picker limited to what the verified seller role may list; title, description, condition, mode Sell/Swap/Free, price, photos, delivery options, review/publish).
- **Auth state:** logged-in (verified account required; signed-out users see the sign-in state).
- **Live on staging:** Not verified on staging — build from code.

## 10. My marketplace listings — `/marketplace/mine`

- **Source:** `frontend_web/landing_next/app/(public)/marketplace/mine/page.tsx` (282 bytes) → `features/marketplace/goods-listings-v2.tsx`. Title: "My marketplace listings | ChemistTasker" (noindex).
- **Headline + key real copy (verbatim):** Title as above; the workspace lists the signed-in user's own goods listings with status and management actions (contents not quoted — list states come from the API).
- **Key components/sections:** My-listings list (status, edit/withdraw), link back to catalogue and to Add item.
- **Auth state:** logged-in.
- **Live on staging:** Not verified on staging — build from code.

## 11. My marketplace exchanges — `/marketplace/exchanges`

- **Source:** `frontend_web/landing_next/app/(public)/marketplace/exchanges/page.tsx` (292 bytes) → `features/marketplace/workspace.tsx` (`GoodsWorkspace view="exchanges"`). Title: "My marketplace exchanges | ChemistTasker" (noindex).
- **Headline + key real copy (verbatim):** Title as above; workspace shows the user's swap/exchange threads (proposals, accept/decline, status).
- **Key components/sections:** Exchanges workspace (thread list, proposal detail, accept/decline actions).
- **Auth state:** logged-in.
- **Live on staging:** Not verified on staging — build from code.

## 12. Internal transfers — `/marketplace/transfers` ⚠ NEW IN #281

- **Source:** `frontend_web/landing_next/app/(public)/marketplace/transfers/page.tsx` (297 bytes) → `features/marketplace/internal-transfers.tsx`. Title: "Internal transfers | ChemistTasker" (noindex). **This route folder did not exist at `1f00f6b4`** — added in the #281 head.
- **Headline + key real copy (verbatim):** Title as above. (Body copy lives in `internal-transfers.tsx`; not read line-by-line for this manifest — see "Could not verify".)
- **Key components/sections:** Internal transfers list/workspace (transfers between the user's own pharmacies/organisation).
- **Auth state:** logged-in.
- **Live on staging:** Not verified on staging — build from code.

## 13. Catalogue suggestions — `/marketplace/catalogue` ⚠ NEW IN #281

- **Source:** `frontend_web/landing_next/app/(public)/marketplace/catalogue/page.tsx` (300 bytes) → `features/marketplace/catalogue-proposals.tsx`. Title: "Catalogue suggestions | ChemistTasker" (noindex). **This route folder did not exist at `1f00f6b4`** — added in the #281 head.
- **Headline + key real copy (verbatim):** Title as above. (Body copy lives in `catalogue-proposals.tsx`; not read line-by-line — see "Could not verify".)
- **Key components/sections:** Catalogue proposal form/list (suggest a category/item for the policy-controlled catalogue).
- **Auth state:** logged-in (assumed — proposal flow is account-based; verify against `catalogue-proposals.tsx` before building).
- **Live on staging:** Not verified on staging — build from code.

## 14. Marketplace listing detail — `/marketplace/items/:id/:slug`

- **Source:** `frontend_web/landing_next/app/(public)/marketplace/items/[id]/[slug]/page.tsx` (439 bytes) → `marketplace-item.tsx` (9,542 bytes). Title: "Marketplace listing | ChemistTasker" — "View an approved public ChemistTasker marketplace listing."
- **Headline + key real copy (verbatim):** H1 is the listing title (dynamic). Price renders as "Free" (mode FREE), "Swap" (mode SWAP), or an AUD amount. Signed-out CTA: "Sign in to contact seller". Signed-in CTA: "Check eligibility and enquire". Missing state: "This listing is no longer public." / "It may have been withdrawn, completed or removed during review." Error state: "The listing can't load right now." / "This is a service problem. Please retry or return to the public catalogue."
- **Key components/sections:** Listing gallery, title/description, category, condition, mode/price, seller role label, coarse location, permitted-buyer labels, delivery options, postage payer/organiser, eligibility enquiry dialog.
- **Auth state:** public + login to act (view logged-out; contact/enquire needs sign-in + eligibility).
- **Live on staging:** Not verified on staging — build from code.

## 15. Private ethical exchange entry — `/marketplace/medicines`

- **Source:** `frontend_web/landing_next/app/(public)/marketplace/medicines/page.tsx` (1,946 bytes; native Next page). Title: "Private ethical exchange | ChemistTasker" — "Learn how eligible Australian pharmacies access ChemistTasker's permission-gated ethical stock exchange." (noindex).
- **Headline + key real copy (verbatim):**
  - Eyebrow: "PRIVATE ETHICAL EXCHANGE" — H1: "Protected stock. Accountable exchange." — "Medicine inventory is available only to admitted pharmacies and authorised people acting within a verified pharmacy context." Buttons: "Check secure access", "Browse public goods".
  - "A separate path for ethical stock." — "The public marketplace never previews medicine names, stock levels, prices, photos or participating pharmacies."
  - Steps: "Verified pharmacy context" / "Access is tied to an approved pharmacy and the person's current authority there." · "Premises admission" / "Required evidence and application status are reviewed before inventory access." · "Scoped permissions" / "Every listing, enquiry, reservation and transfer is checked for that action."
- **Key components/sections:** Ethical-entry hero (lock icon); 3-step access explainer; links to `/marketplace/ethical/access` and `/marketplace`.
- **Auth state:** public (information page; access itself is permission-gated).
- **Live on staging:** Not verified on staging — build from code.

## 16. Ethical marketplace — `/marketplace/ethical`

- **Source:** `frontend_web/landing_next/app/(ethical)/marketplace/ethical/page.tsx` (276 bytes) → `features/marketplace/ethical-workspace-v2.tsx` (`EthicalWorkspaceV2 view="home"`). Title: "Overview | Ethical marketplace | ChemistTasker".
- **Headline + key real copy (verbatim):** Title as above. The workspace is permission-gated: without an admitted pharmacy context it shows the access/blocker state (see screen 17); with context it shows the overview. (No public hero copy — this is a workspace, not a marketing page.)
- **Key components/sections:** Ethical workspace shell (pharmacy-context switcher, blocker/access notices, overview).
- **Auth state:** logged-in + admitted pharmacy context required.
- **Live on staging:** Not verified on staging — build from code.

## 17. Ethical access — `/marketplace/ethical/access`

- **Source:** `frontend_web/landing_next/app/(ethical)/marketplace/ethical/access/page.tsx` (225 bytes) → `features/marketplace/workspace.tsx` (`EthicalWorkspace view="access"`). Title: "Access".
- **Headline + key real copy (verbatim):** Title as above. Access flow: premises admission evidence + application status review before inventory access (per screen 15 copy).
- **Key components/sections:** Access checker (pharmacy context, admission evidence, application status, blockers).
- **Auth state:** logged-in + pharmacy context.
- **Live on staging:** Not verified on staging — build from code.

## 18. Ethical inventory — `/marketplace/ethical/inventory`

- **Source:** `frontend_web/landing_next/app/(ethical)/marketplace/ethical/inventory/page.tsx` (244 bytes) → `features/marketplace/ethical-workspace-v2.tsx` (`view="inventory"`). Title: "Inventory".
- **Headline + key real copy (verbatim):** Title as above. Inventory is medicine lots per admitted pharmacy; no medicine names, stock levels, prices or photos ever appear in the public marketplace.
- **Key components/sections:** Lot list per pharmacy (permission-scoped), lot detail, reservation actions.
- **Auth state:** logged-in + admitted pharmacy context.
- **Live on staging:** Not verified on staging — build from code.

## 19. Ethical my listings — `/marketplace/ethical/listings`

- **Source:** `frontend_web/landing_next/app/(ethical)/marketplace/ethical/listings/page.tsx` (245 bytes) → `features/marketplace/ethical-workspace-v2.tsx` (`view="listings"`). Title: "My listings".
- **Headline + key real copy (verbatim):** Title as above.
- **Key components/sections:** The pharmacy's own ethical listings (status, manage actions).
- **Auth state:** logged-in + admitted pharmacy context.
- **Live on staging:** Not verified on staging — build from code.

## 20. Ethical new listing — `/marketplace/ethical/listings/new`

- **Source:** `frontend_web/landing_next/app/(ethical)/marketplace/ethical/listings/new/page.tsx` (242 bytes) → `features/marketplace/ethical-workspace-v2.tsx` (`view="new"`).
- **Headline + key real copy (verbatim):** No separate page title read (242-byte wrapper; view is `"new"` per the `View` union in `ethical-workspace-v2.tsx`). Treat as the new-ethical-listing form state of screen 19.
- **Key components/sections:** New ethical listing form (permission-scoped fields).
- **Auth state:** logged-in + admitted pharmacy context.
- **Live on staging:** Not verified on staging — build from code.

## 21. Ethical transfers — `/marketplace/ethical/transfers`

- **Source:** `frontend_web/landing_next/app/(ethical)/marketplace/ethical/transfers/page.tsx` (244 bytes) → `features/marketplace/ethical-workspace-v2.tsx` (`view="transfers"`). Title: "Transfers".
- **Headline + key real copy (verbatim):** Title as above.
- **Key components/sections:** Ethical stock transfer list (scoped permissions per listing/enquiry/reservation/transfer).
- **Auth state:** logged-in + admitted pharmacy context.
- **Live on staging:** Not verified on staging — build from code.

## 22. Community hubs — `/hubs`

- **Source:** `frontend_web/landing_next/app/hubs/page.tsx` (1,284 bytes; native Next page, server-rendered from `lib/hub-server`).
- **Headline + key real copy (verbatim):**
  - Eyebrow: "Connected by pharmacy" — H1: "Find your community." — "Read, learn, and exchange perspectives with people who understand your work."
  - Hub cards (six): "ChemistTasker Hub", "Pharmacist Hub", "Intern Hub", "Pharmacy Team Hub", "New to Pharmacy Hub", "Owner Hub" — each: "Community hub" / "Explore the conversation".
  - Notice: "Everyone can read these hubs. Verified members can post and interact in the shared hub and their own role hub. Private pharmacy, organisation, and internal staff hubs are accessible only to authorised members."
  - Metadata: "Community hubs | ChemistTasker" — "Six public pharmacy communities: ChemistTasker, Pharmacist, Intern, Pharmacy Team, New to Pharmacy and Owner. Read openly and participate with your existing account."
- **Key components/sections:** Hub grid (6 cards linking to `/hubs/:hub`); read-open notice.
- **Auth state:** public (read logged-out; posting/interacting needs a verified signed-in account).
- **Live on staging:** Not verified on staging — build from code.

## 23. Hub detail — `/hubs/:hub` (one template, six instances)

- **Source:** `frontend_web/landing_next/app/hubs/[hub]/page.tsx` (1,051 bytes) → `frontend_web/landing_next/app/hubs/community-client.tsx` (19,916 bytes, `CommunityFeed`). Hub labels: `public` → "ChemistTasker Hub", `pharmacist` → "Pharmacist Hub", `intern` → "Intern Hub", `staff` → "Pharmacy Team Hub", `explorer` → "New to Pharmacy Hub", `owner` → "Owner Hub".
- **Headline + key real copy (verbatim):** H1 is the hub label (e.g. "Pharmacist Hub"). Metadata: "Read public discussions in the {label}. Verified eligible members can post, reply and react using their existing account." Composer (verified members only); attachment limit: "{name} is larger than the 15 MB attachment limit." Unauthorised post attempt redirects to login for that hub.
- **Key components/sections:** Hub feed (post cards, polls with voting, reactions, replies, report action, composer with attachments, pagination); post → `/hubs/posts/:id`.
- **Auth state:** public + login to act (read logged-out; post/reply/react/vote need a verified eligible account).
- **Live on staging:** Not verified on staging — build from code.

## 24. Hub post — `/hubs/posts/:id`

- **Source:** `frontend_web/landing_next/app/hubs/posts/[id]/page.tsx` (745 bytes) → `community-client.tsx` (`PostPage`/`PostView`). Title is the post's editorial title, or "Conversation unavailable".
- **Headline + key real copy (verbatim):** H1 is the post title (dynamic). Report confirmation: "Report received. A publisher will review it." Unauthorised actions redirect to login for that post.
- **Key components/sections:** Single post view (body, attachments, poll, comments/replies, edit/remove for own posts, report flow).
- **Auth state:** public + login to act (read logged-out; comment/react/report need sign-in).
- **Live on staging:** Not verified on staging — build from code.

## 25. Blog — `/blog`

- **Source:** `frontend_web/landing_next/app/(hub)/blog/page.tsx` (814 bytes) → `frontend_web/landing_next/app/(hub)/components/listing.tsx` (6,259 bytes, kind `"blog"`).
- **Headline + key real copy (verbatim):**
  - Eyebrow: "THE CHEMISTTASKER JOURNAL" — H1: "Fresh perspectives. / Better pharmacy days." — "Practical guides to locum pharmacy work, hiring and connected teams in Australia. Explore career advice and everyday pharmacy perspectives." Notes: "Written by our team", "Open conversations". Visual card: "Good ideas. / Shared openly." / "Room to learn. Space to grow." / "People. Pharmacy. Possibility."
  - Metadata: "Pharmacy insights & practical guides | ChemistTasker Blog" — "Ideas, guides and stories for Australian pharmacy professionals. Read the ChemistTasker journal and join the conversation."
- **Key components/sections:** Journal hero; search + topic filters; article cards (cover, kind, read minutes, author, excerpt) linking to `/blog/:slug`.
- **Auth state:** public (read logged-out; commenting goes through the hubs/community sign-in).
- **Live on staging:** Not verified on staging — build from code.

## 26. Blog article — `/blog/:slug`

- **Source:** `frontend_web/landing_next/app/(hub)/blog/[slug]/page.tsx` (371 bytes) → `app/(hub)/components/article-detail.tsx`. Metadata/title are per-article (from the API).
- **Headline + key real copy (verbatim):** H1 is the article title (dynamic, from the API); article body, cover, author, read time, topic.
- **Key components/sections:** Article detail (hero, body rich content, author, related links, back to `/blog`).
- **Auth state:** public.
- **Live on staging:** Not verified on staging — build from code.

## 27. News — `/news`

- **Source:** `frontend_web/landing_next/app/(hub)/news/page.tsx` (805 bytes) → `app/(hub)/components/listing.tsx` (kind `"news"`).
- **Headline + key real copy (verbatim):**
  - Eyebrow: "PHARMACY NEWS & UPDATES" — H1: "Stay informed. / Stay connected." — "The updates that matter to Australian pharmacy. Follow industry news, explore career opportunities, and add your voice to the conversation." Notes: "Industry & TGA updates", "Open conversations". Visual card: "One profession. / Many perspectives." / "Your voice belongs here." / "People. Pharmacy. Possibility."
  - Metadata: "Pharmacy news & community | ChemistTasker" — "Follow Australian pharmacy industry news, TGA updates and career stories. Share your perspective in the public ChemistTasker hub."
- **Key components/sections:** News hero; search + topic filters; article cards linking to `/news/:slug`.
- **Auth state:** public.
- **Live on staging:** Not verified on staging — build from code.

## 28. News article — `/news/:slug`

- **Source:** `frontend_web/landing_next/app/(hub)/news/[slug]/page.tsx` (371 bytes) → `app/(hub)/components/article-detail.tsx`. Metadata/title are per-article (from the API).
- **Headline + key real copy (verbatim):** H1 is the article title (dynamic, from the API); article body, cover, author, read time, topic.
- **Key components/sections:** Article detail (hero, body rich content, author, related links, back to `/news`).
- **Auth state:** public.
- **Live on staging:** Not verified on staging — build from code.

## 29. Learning — `/learning`

- **Source:** `frontend_web/landing_next/app/(public)/learning/page.tsx` (5,645 bytes; native Next page) + `learning.module.css`.
- **Headline + key real copy (verbatim):**
  - H1: "Learn across the pharmacy community." — "Shared resources for everyone, with role-relevant pathways when you are signed in."
  - Nav links: "Community discussions" (`/hubs`), "Blog" (`/blog`), "News" (`/news`).
  - Section: "Learning resources" — "Editorial resources tagged for learning are shown here."
  - Role pathways (signed-in, by role): OWNER "Business, leadership and pharmacy operations"; PHARMACIST "Clinical practice, career and professional development"; INTERN "Internship, registration and workplace development"; STUDENT "Study, placement and transition to practice"; TECHNICIAN "Dispensary workflow and workplace development"; ASSISTANT "Retail pharmacy, customer service and workplace development"; EXPLORER "Career discovery and pharmacy pathways"; CAREER_SWITCHER "Career transition and pharmacy pathways".
  - Empty state: "No learning resources are published yet." / "Published resources tagged with the learning topic will appear here." Error state: "Learning resources can't load right now." / "This is a service problem rather than an empty learning library." Button: "Try again".
- **Key components/sections:** Learning hero (GraduationCap icon); role-pathway banner (signed-in); article grid (cover, kind, read minutes, author badge, excerpt).
- **Auth state:** public (richer when signed-in — role-relevant pathway banner).
- **Live on staging:** Not verified on staging — build from code.

## 30. Paediatric calculator — `/calculator`

- **Source:** `frontend_web/landing_next/app/calculator/page.tsx` (751 bytes) → `features/paediatric-calculator/components/calculator.tsx` + `calculator.css` (25,628 bytes). Uses `PublicHeader`/`PublicFooter` directly (no `PublicEntry`).
- **Headline + key real copy (verbatim):** Metadata: "Paediatric anti-infective calculator | ChemistTasker" — "Source-linked oral paediatric anti-infective calculations for health professionals. Clinical validation pending." (robots: noindex, nofollow). Home-page card: "Children's dose calculator" / "Oral anti-infectives · Source-linked doses".
- **Key components/sections:** Calculator workspace (weight/age inputs, anti-infective selection, source-linked dose results, warnings). Body copy lives in the calculator feature components — not quoted beyond the metadata above.
- **Auth state:** public (logged-out).
- **Live on staging:** Not verified on staging — build from code.

## 31. Login — `/login`

- **Source:** `frontend_web/landing_next/app/(public)/login/page.tsx` (380 bytes) → `PublicEntry page="login"` → `frontend_web/landing_next/migrated/pages/login.tsx` (16,152 bytes). Also exists in Vite (`frontend_web/src/main.tsx`, `login`); Figma builds the Next copy once. SHA-identical wrapper at both heads.
- **Headline + key real copy (verbatim):**
  - Metadata: "Welcome back. | ChemistTasker" — "Sign in to continue to your ChemistTasker workspace or return to the task that brought you here." (noindex).
  - In-app title: "Welcome Back". Fields: "Email", "Password" (show/hide). Error: "Please enter both email and password".
  - Two-factor challenge state title: "Verify it's you" (methods: email / authenticator / backup code). Expired code: "Your sign-in code expired. Sign in again." Unverified email routes to `/otp-verify`.
- **Key components/sections:** `AuthLayout` card; email + password fields; remember-me; 2FA code step; forgot-password link; register link; return-to-destination handling (`?next=`).
- **Auth state:** public/logged-out (entry point; signed-in users are routed onward).
- **Live on staging:** **Verified live 1 Dec 2026** — login page renders its form.

## 32. Register — `/register`

- **Source:** `frontend_web/landing_next/app/(public)/register/page.tsx` (403 bytes) → `PublicEntry page="register"` → `frontend_web/landing_next/migrated/pages/register.tsx` (11,178 bytes). Also exists in Vite; Figma builds the Next copy once.
- **Headline + key real copy (verbatim):**
  - Metadata: "Create your account | ChemistTasker" — "Create a ChemistTasker account and choose the starting role that best matches how you use pharmacy work today." (noindex).
  - In-app title: "Create Account". Role picker (`SignupRolePicker`, shared UI): roles OWNER, PHARMACIST, OTHER_STAFF, EXPLORER; EXPLORER additionally asks newcomer type + date of birth. Fields: email, password, confirm password; legal-documents acceptance (terms/privacy versions loaded from the API).
- **Key components/sections:** `AuthLayout` card; role picker; email/password/confirm fields; legal acceptance; "Loading legal documents…" state; on success routes to email verification (`/otp-verify`).
- **Auth state:** public/logged-out (signed-in users are redirected to `/dashboard`).
- **Live on staging:** **Verified live 1 Dec 2026** — register page renders its form.

## 33. Email OTP verify — `/otp-verify`

- **Source:** `frontend_web/landing_next/app/(public)/otp-verify/page.tsx` (368 bytes) → `PublicEntry page="OTPVerify"` → `frontend_web/landing_next/migrated/pages/OTPVerify.tsx` (5,632 bytes). Also exists in Vite; Figma builds the Next copy once.
- **Headline + key real copy (verbatim):**
  - Metadata: "Verify your email | ChemistTasker" — "Verify your email address to continue setting up your ChemistTasker account." (noindex).
  - In-app title: "Email Verification". Error: "Verification failed. Please check your code." Status: "A new code has been sent to the corrected email address." Includes a correct-registration-email flow ("Could not change email. Please try again.") and resend with cooldown.
- **Key components/sections:** `AuthLayout` card; email (pre-filled from registration) + OTP code fields; verify button; resend code; correct-email action.
- **Auth state:** public/logged-out (post-registration step).
- **Live on staging:** Not verified on staging — build from code.

## 34. Mobile verify — `/mobile-verify`

- **Source:** `frontend_web/landing_next/app/(public)/mobile-verify/page.tsx` (384 bytes) → `PublicEntry page="MobileOTPVerify"` → `frontend_web/landing_next/migrated/pages/MobileOTPVerify.tsx` (9,787 bytes). Also exists in Vite; Figma builds the Next copy once.
- **Headline + key real copy (verbatim):**
  - Metadata: "Verify your mobile | ChemistTasker" — "Confirm your mobile number and identity details to continue your ChemistTasker setup." (noindex).
  - In-app title: "Mobile Verification". Status: "We sent a code to your mobile." Test-mode status: "Test mode: no SMS sent. Your code is {code}."
- **Key components/sections:** `AuthLayout` card; mobile-number field (pre-filled from account), OTP code field, request/resend code, identity-details step (overseas-mobile skip rules in code).
- **Auth state:** public/logged-out (post-registration / setup step; uses the signed-in session where present).
- **Live on staging:** Not verified on staging — build from code.

## 35. Mobile checkout return — `/mobile-checkout-return`

- **Source:** `frontend_web/landing_next/app/(public)/mobile-checkout-return/page.tsx` (361 bytes) → `PublicEntry page="MobileCheckoutReturnPage"` → `frontend_web/landing_next/migrated/pages/MobileCheckoutReturnPage.tsx` (3,041 bytes). Also exists in Vite; Figma builds the Next copy once.
- **Headline + key real copy (verbatim):**
  - Metadata: "Return to the ChemistTasker app" — "Continue in the ChemistTasker mobile app after checkout." (noindex).
  - In-app: "Returning to ChemistTasker" — "We are trying to reopen the ChemistTasker app and return you to your workspace." Status: "Opening the app…" — "If the app did not open, choose the next step below. Your checkout return details remain in the handoff link." Fallbacks: Google Play / App Store links (`mobileAppLinks`).
- **Key components/sections:** Return interstitial (deep-link attempt + store fallbacks). No form.
- **Auth state:** public (handoff from mobile checkout; deep-links back into the app).
- **Live on staging:** Not verified on staging — build from code.

## 36. Password reset request — `/password-reset`

- **Source:** `frontend_web/landing_next/app/(public)/password-reset/page.tsx` (377 bytes) → `PublicEntry page="PasswordResetRequestPage"` → `frontend_web/landing_next/migrated/pages/PasswordResetRequestPage.tsx` (1,876 bytes). Also exists in Vite; Figma builds the Next copy once.
- **Headline + key real copy (verbatim):**
  - Metadata: "Reset your password | ChemistTasker" — "Request a secure password reset link for your ChemistTasker account." (noindex).
  - In-app title: "Reset Your Password". Field: "Email". Button: "Send Reset Link". Success: "If this email is registered, a reset link has been sent." Error: "Something went wrong. Please try again."
- **Key components/sections:** `AuthLayout` card; single email field + submit.
- **Auth state:** public/logged-out.
- **Live on staging:** Not verified on staging — build from code.

## 37. Set new password — `/reset-password/:uid/:token`

- **Source:** `frontend_web/landing_next/app/(public)/reset-password/[uid]/[token]/page.tsx` (354 bytes) → `PublicEntry page="ResetPasswordPage"` → `frontend_web/landing_next/migrated/pages/ResetPasswordPage.tsx` (3,122 bytes). Also exists in Vite (`reset-password/:uid/:token`); Figma builds the Next copy once.
- **Headline + key real copy (verbatim):**
  - Metadata: "Set a new password | ChemistTasker" — "Choose a new password for your ChemistTasker account." (noindex).
  - In-app title: "Set a New Password". Fields: new password + confirm password (show/hide). Error: "Passwords do not match".
- **Key components/sections:** `AuthLayout` card; two password fields + submit; success routes back to login.
- **Auth state:** token (reached from the emailed reset link; no prior session needed).
- **Live on staging:** Not verified on staging — build from code.

## 38. Terms of service — `/terms-of-service`

- **Source:** `frontend_web/landing_next/app/(public)/terms-of-service/page.tsx` (517 bytes) → `PublicHero` + `PublicEntry page="TermsOfServicePage"` → `frontend_web/landing_next/migrated/pages/TermsOfServicePage.tsx` (695 bytes, versioned legal doc via `LegalDocumentShell` + `LegalDocumentBody` documentKey `"terms-of-service"`). Also exists in Vite; Figma builds the Next copy once.
- **Headline + key real copy (verbatim):** Hero: "A shared understanding." — "The terms that guide your use of ChemistTasker." In-app shell title: "Terms of Service". Body is the versioned legal document from the API (`?version=` supported); loading state: "Loading document…".
- **Key components/sections:** PublicHero; versioned legal-document shell (effective/version meta, body).
- **Auth state:** public.
- **Live on staging:** Not verified on staging — build from code.

## 39. Privacy policy — `/privacy-policy`

- **Source:** `frontend_web/landing_next/app/(public)/privacy-policy/page.tsx` (528 bytes) → `PublicHero` + `PublicEntry page="PrivacyPolicyPage"` → `frontend_web/landing_next/migrated/pages/PrivacyPolicyPage.tsx` (799 bytes, `LegalDocumentBody` documentKey `"privacy-policy"` + `InformationVisibility`). Also exists in Vite; Figma builds the Next copy once.
- **Headline + key real copy (verbatim):** Hero: "Your privacy matters." — "How ChemistTasker handles and protects your information." In-app shell title: "Privacy Policy".
- **Key components/sections:** PublicHero; versioned legal-document shell; information-visibility explainer.
- **Auth state:** public.
- **Live on staging:** Not verified on staging — build from code.

## 40. Account deletion — `/account-deletion`

- **Source:** `frontend_web/landing_next/app/(public)/account-deletion/page.tsx` (551 bytes) → `PublicHero` + `PublicEntry page="AccountDeletionPage"` → `frontend_web/landing_next/migrated/pages/AccountDeletionPage.tsx` (617 bytes, `LegalDocumentShell` + `AccountDeletionInformation`). Also exists in Vite; Figma builds the Next copy once.
- **Headline + key real copy (verbatim):** Hero: "Your account. Your choice." — "Find out how to request account deletion and what happens next." (noindex). In-app shell title: "Pause or delete your account" (effective date shown as "ChemistTasker Pty Ltd"). Content is driven by query params (`account_state`, `deletion_due_at`, `cleanup_pending`).
- **Key components/sections:** PublicHero; account-state explainer (pause vs delete, deletion due date, cleanup pending).
- **Auth state:** public (content personalises when reached from an account flow).
- **Live on staging:** Not verified on staging — build from code.

## 41. Contact — `/contact`

- **Source:** `frontend_web/landing_next/app/(public)/contact/page.tsx` (555 bytes) → `PublicHero` + `PublicEntry page="Contact"` → `frontend_web/landing_next/migrated/pages/Contact.tsx` (2,017 bytes) → `PublicContactFormSection`. Also exists in Vite only as a component, not a route; Next is canonical.
- **Headline + key real copy (verbatim):**
  - Hero: "Let's talk pharmacy." — "Have a question, an idea or something you need a hand with? We're here to help."
  - Form (default): "How can we help?" — "Send a message to the ChemistTasker team."
  - Access-request variant (`?request=access&path=…`): "Request access" — "Explain what you need to do. The team will review your request; your permissions do not change when you submit it." Success: "Your access request has been submitted for review. Your permissions have not changed."
  - Unavailable-session notice: "Your account could not be checked. Your draft is kept here." Button: "Retry".
- **Key components/sections:** PublicHero; contact form (name, email, subject, message, submit; pre-filled when signed in; draft kept on session failure).
- **Auth state:** public (works logged-out; pre-fills when signed in).
- **Live on staging:** Not verified on staging — build from code.

## 42. Publishing workspace — `/content`

- **Source:** `frontend_web/landing_next/app/content/page.tsx` (104 bytes) → `frontend_web/landing_next/app/content/workspace.tsx` (19,177 bytes). No Vite equivalent route (publishing is Next-only).
- **Headline + key real copy (verbatim):**
  - H1: "A place for your perspective." — "Write, review, and share with the pharmacy community." Eyebrow: "ChemistTasker publishing".
  - No-access state: "Your publishing workspace" — "Publishing requires an invitation and assigned responsibilities. Accept the invitation sent to your email or ask for your access to be reviewed." Button: "Request access" / "Sign in".
  - Tabs: "Content", "Moderation", "Team" (admin only). List header: "{area} — {count} documents". Empty state: "Your next story starts here." / "Create a draft, add your perspective, and share it when it is ready." Editor states: "Draft saved.", "Content published.", "Publication scheduled.", "Content archived.", "Submitted for review.", "Returned to draft." Status chips: "Unsaved changes", "New draft".
- **Key components/sections:** Publishing shell; document list (title, status, area); rich-text editor (title, slug, excerpt, cover, body document, preview); moderation + team tabs.
- **Auth state:** logged-in + invited publishing role (invitation-gated; anonymous users are sent to sign in).
- **Live on staging:** Not verified on staging — build from code.

## 43. Accept publishing invite — `/content/invite/:token`

- **Source:** `frontend_web/landing_next/app/content/invite/[token]/page.tsx` (169 bytes) → `accept.tsx` (2,279 bytes). No Vite equivalent route.
- **Headline + key real copy (verbatim):**
  - H1: "Your perspective belongs here." — "Accept using the verified account for the email address that received this invitation. Invitations expire after seven days." Signed-in line: "Signed in as {email}. Your existing account will receive the assigned publishing permissions." Buttons: "Accept invitation" / "Use another account" / "Log in to accept" / "Create an account". Note: "If you create an account, verify your email and return to this invitation."
  - Done state: "Welcome to the publishing team." — "Your responsibilities are ready in the publishing workspace." Button: "Open publishing workspace".
- **Key components/sections:** Invite card (`ct-invite`); accept action; account switcher.
- **Auth state:** token/invite (works logged-out; accept needs the verified account for the invited email).
- **Live on staging:** Not verified on staging — build from code.

## 44. Share QR — `/share/qr` ⚠ VITE-ONLY (no Next route)

- **Source:** `frontend_web/src/pages/ShareQrPage.tsx` (2,751 bytes), routed in `frontend_web/src/main.tsx` (`share/qr`). There is **no** `landing_next` route for this — it is served by the Vite app. Figma still builds it once, in the Public file, flagged Vite-only.
- **Headline + key real copy (verbatim):**
  - H1: "Share a ChemistTasker code" — "Show this QR to someone in the ChemistTasker mobile app, or copy the link below." Button: "Copy link".
  - Invalid state: "This code is invalid or is no longer supported. No membership action was taken."
  - Disclaimer: "Sharing this code does not approve employment or add a favourite. Membership applications still require the existing review and approval steps. Share invitation tokens only with intended applicants."
  - QR targets (by `?kind=`): `worker` → "Public worker listing" (`/talent/public-board?reference_code=…`); `pharmacy-invite` → "Pharmacy membership application" (`/membership/apply/{token}`); `organization` → "Public organisation profile" (`/organization/{slug}`).
- **Key components/sections:** QR code (256px), target label + link, copy-link button, "ChemistTasker home" back link.
- **Auth state:** public (link/token-gated content; no account needed to view the QR).
- **Live on staging:** Not verified on staging — build from code.

## 45. Membership apply — `/membership/apply/:token` ⚠ VITE-ONLY (no Next route)

- **Source:** `frontend_web/src/pages/MembershipApplyPage.tsx` (20,574 bytes), routed in `frontend_web/src/main.tsx` (`membership/apply/:token`). There is **no** `landing_next` route for this — it is served by the Vite app. Figma still builds it once, in the Public file, flagged Vite-only.
- **Headline + key real copy (verbatim):**
  - In-app title (all states): "Join This Pharmacy".
  - Pay note: "Favourite-list membership does not set a standing pay rate or payment method. Your private ChemistTasker Payment Profile remains the source of truth for TFN vs ABN. Each accepted shift freezes the final rate and routes TFN work to payroll/timesheet processing or verified ABN work to invoicing."
  - Date-of-birth helper: "Used to apply age-dependent Pharmacy Award rates correctly."
- **Key components/sections:** `AuthLayout` card; magic-link token lookup; membership application form (personal details, date of birth, TFN/ABN context, payment-profile note); submit → review/approval steps.
- **Auth state:** token/invite (reached from a pharmacy invitation; works with or without an existing account).
- **Live on staging:** Not verified on staging — build from code.

## 46. Referee questionnaire — `/referee/questionnaire/:token`

- **Source:** `frontend_web/landing_next/app/(public)/referee/questionnaire/[token]/page.tsx` (377 bytes) → `PublicEntry page="onboarding/RefereeQuestionnairePage"` → `frontend_web/landing_next/migrated/pages/onboarding/RefereeQuestionnairePage.tsx` (851 bytes). Also exists in Vite (`referee/questionnaire/:token`); Figma builds the Next copy once.
- **Headline + key real copy (verbatim):** Metadata: "Reference questionnaire | ChemistTasker" — "Complete a requested professional reference securely." In-app title: "Reference questionnaire".
- **Key components/sections:** `AuthLayout` card; reference form (token-gated). Header collapses to "Need help?" on this route (see header note).
- **Auth state:** token/invite (no account needed; reached from the emailed reference link).
- **Live on staging:** Not verified on staging — build from code.

## 47. Referee reject — `/onboarding/referee-reject/:token`

- **Source:** `frontend_web/landing_next/app/(public)/onboarding/referee-reject/[token]/page.tsx` (354 bytes) → `PublicEntry page="onboarding/RefereeRejectPage"` → `frontend_web/landing_next/migrated/pages/onboarding/RefereeRejectPage.tsx` (832 bytes). Also exists in Vite (`onboarding/referee-reject/:token`); Figma builds the Next copy once.
- **Headline + key real copy (verbatim):** Metadata: "Reference request | ChemistTasker" — "Manage this professional reference request." In-app title: "Reference request".
- **Key components/sections:** `AuthLayout` card; decline/manage-reference actions (token-gated). Header collapses to "Need help?" on this route.
- **Auth state:** token/invite.
- **Live on staging:** Not verified on staging — build from code.

## 48. Dashboard gate — `/dashboard`

- **Source:** `frontend_web/landing_next/app/dashboard/page.tsx` (1,238 bytes; **changed since the inventory head** — was 868 bytes). No Vite equivalent (Vite owns the dashboards themselves; this Next page only routes).
- **Headline + key real copy (verbatim):**
  - Loading: "Opening your dashboard…"
  - Anonymous: redirects to login (`/login?next=/dashboard`).
  - Unavailable: "Your account is temporarily unavailable." Button: "Try again".
  - No dashboard assigned: "Access unavailable" — "Your current account does not have a dashboard assigned. Ask the ChemistTasker team to review which workspace you need." Link: "Request access". Note: "Your permissions stay the same until an authorised person changes them."
- **Key components/sections:** Gate/redirect only — no dashboard UI here. Build as a single minimal frame (3 states: loading / unavailable / access-unavailable), not a full screen.
- **Auth state:** logged-in (anonymous users are bounced to login before seeing anything).
- **Live on staging:** Not verified on staging — build from code.

## 49. Not found — 404 (any unmatched public URL)

- **Source:** `frontend_web/landing_next/app/not-found.tsx` (1,152 bytes). No Vite equivalent in the public set.
- **Headline + key real copy (verbatim):**
  - Eyebrow: "Page not found" — H1: "This page isn't here." — "The link may have changed. Find pharmacy shifts, explore talent or return to ChemistTasker." Buttons: "Back to home" (`/`), "Find shifts" (`/shifts/public-board`).
- **Key components/sections:** Minimal centred error frame (no header/footer chrome in code — plain `main`).
- **Auth state:** public.
- **Live on staging:** Not verified on staging — build from code.

---

## Redirect-only routes (NOT Figma screens — do not build as frames)

| Route | Source | Behaviour |
|---|---|---|
| `/contact-us` | `frontend_web/landing_next/app/(public)/contact-us/page.tsx` (98 bytes) | `redirect('/contact')` — no UI of its own. |
| `/community/sign-in` | `frontend_web/landing_next/app/(hub)/community/sign-in/page.tsx` (295 bytes) | Redirects to `/login?next={hub/blog/news/content path}`. (An unused `sign-in-form.tsx` sits beside it — email/password form with "Log in to the community" and "Forgot your password?" — do not build it; the page never renders it.) |

## Duplicates — one public set, not two copies

These routes exist in **both** routers. Figma builds each **once**, from the Next/migrated version (the one the public site serves):

`/`, `/login`, `/register`, `/otp-verify`, `/mobile-verify`, `/mobile-checkout-return`, `/password-reset`, `/reset-password/:uid/:token`, `/pricing`, `/pricing/organization`, `/shifts/public-board`, `/talent/public-board`, `/shifts/link`, `/organization/:slug`, `/terms-of-service`, `/privacy-policy`, `/account-deletion`, `/referee/questionnaire/:token`, `/onboarding/referee-reject/:token`.

Vite-only public routes (no Next route — build once, flagged Vite-only): `/share/qr`, `/membership/apply/:token`.

Next-only public routes (no Vite route): `/marketplace` (+ `/marketplace/new|mine|exchanges|transfers|catalogue|items/:id/:slug|medicines`), `/marketplace/ethical*`, `/hubs*`, `/blog*`, `/news*`, `/learning`, `/calculator`, `/contact`, `/content*`, `/dashboard` (gate), 404.

Vite-owned routes that are **not** public screens and belong in the Dashboard + Mobile file, not this one: `/onboarding/*`, `/setup/*`, `/kiosk`, all `/dashboard/<role>/*`, `/dashboard/workforce/*`, `/dashboard/my-hours`, `/dashboard/my-leave`, `/dashboard/attendance*`. Next redirects/rewrites those to Vite (`landing_next/next.config.ts`).

---

## Total screen count

**49 public screens** (entries 1–49 above), plus 2 redirect-only routes that are not screens.

Breakdown: home 1 · boards + shared shift + organisation 4 · pricing 2 · marketplace (public) 8 · ethical marketplace 6 · hubs/blog/news/learning 8 · calculator 1 · auth 7 · legal 3 · contact 1 · publishing 2 · Vite-only public 2 · referee 2 · dashboard gate 1 · 404 1. (Hub detail counts as 1 template with 6 instances; blog/news article detail each count as 1 template.)

## Recommended capture order

1. **Home** (`/`) — the anchor frame; header, footer, hero and section system all derive from it.
2. **Public boards** — `/shifts/public-board`, then `/talent/public-board` (shared `PublicHero` board variant + board-card system).
3. **Pricing** — `/pricing`, then `/pricing/organization` (pricing-card system + enquiry form).
4. **Auth (the 7)** — `/login`, `/register`, `/otp-verify`, `/mobile-verify`, `/mobile-checkout-return`, `/password-reset`, `/reset-password/:uid/:token` (shared `AuthLayout` card; login/register first, the rest follow).
5. Marketplace — `/marketplace`, `/marketplace/items/:id/:slug`, `/marketplace/new`, `/marketplace/mine`, `/marketplace/exchanges`, `/marketplace/transfers`, `/marketplace/catalogue`, `/marketplace/medicines`.
6. Ethical marketplace — `/marketplace/ethical`, `/marketplace/ethical/access`, `/marketplace/ethical/inventory`, `/marketplace/ethical/listings`, `/marketplace/ethical/listings/new`, `/marketplace/ethical/transfers`.
7. Community — `/hubs`, `/hubs/:hub`, `/hubs/posts/:id`, `/blog`, `/blog/:slug`, `/news`, `/news/:slug`, `/learning`.
8. Calculator — `/calculator`.
9. Legal + contact — `/terms-of-service`, `/privacy-policy`, `/account-deletion`, `/contact`.
10. Publishing — `/content`, `/content/invite/:token`.
11. Shared shift + organisation — `/shifts/link`, `/organization/:slug`.
12. Vite-only public — `/share/qr`, `/membership/apply/:token`.
13. Referee + gate + 404 — `/referee/questionnaire/:token`, `/onboarding/referee-reject/:token`, `/dashboard` (gate states), 404.

## Screens that exist in code but have no staging equivalent (build from code, not captured)

Everything except the five verified-live screens. In capture order:

- `/shifts/link`, `/organization/:slug`
- `/pricing/organization`
- `/otp-verify`, `/mobile-verify`, `/mobile-checkout-return`, `/password-reset`, `/reset-password/:uid/:token` (login/register are verified live; the other five auth screens are not)
- `/marketplace`, `/marketplace/new`, `/marketplace/mine`, `/marketplace/exchanges`, `/marketplace/transfers`, `/marketplace/catalogue`, `/marketplace/items/:id/:slug`, `/marketplace/medicines`
- `/marketplace/ethical`, `/marketplace/ethical/access`, `/marketplace/ethical/inventory`, `/marketplace/ethical/listings`, `/marketplace/ethical/listings/new`, `/marketplace/ethical/transfers`
- `/hubs`, `/hubs/:hub`, `/hubs/posts/:id`, `/blog`, `/blog/:slug`, `/news`, `/news/:slug`, `/learning`
- `/calculator`
- `/terms-of-service`, `/privacy-policy`, `/account-deletion`, `/contact`
- `/content`, `/content/invite/:token`
- `/share/qr`, `/membership/apply/:token`
- `/referee/questionnaire/:token`, `/onboarding/referee-reject/:token`
- `/dashboard` (gate), 404

That is **43 of 49 screens** with no supplied staging equivalent. Verified live on staging (capture, don't rebuild from code alone): `/` (home), `/shifts/public-board`, `/talent/public-board`, `/pricing`, `/login`, `/register` — 6 screens.

## Could not verify / open items

- **Internal-transfer and catalogue-proposal body copy** (screens 12–13): the route wrappers and titles were read at the #281 head, but `features/marketplace/internal-transfers.tsx` and `features/marketplace/catalogue-proposals.tsx` were not read line-by-line. Confirm their headings, empty states and auth gating from those files before building.
- **Calculator body copy** (screen 30): only the page wrapper + metadata were read; the dose-result copy lives in `features/paediatric-calculator/components/calculator.tsx` and was not quoted. Build its states from that component.
- **Ethical workspace body copy** (screens 16–21): titles and the `view` union were read, but the workspace's headings, blocker copy and form fields in `ethical-workspace-v2.tsx` / `workspace.tsx` were only skimmed, not fully quoted. Confirm before building.
- **Add-item wizard step copy** (screen 9): `STEP_TITLES` and end states were read; per-step field labels in `add-item-wizard.tsx` (39,408 bytes) were not fully quoted.
- **Migrated-vs-Vite divergence** (screens 2, 3, 6): the migrated copies differ from the Vite originals in size and structure (see verification note). This manifest follows the Next/migrated versions; a line-level diff of the two copies was not produced — if the Dashboard + Mobile manifest needs the Vite originals, it should diff them explicitly.
- **No 429s encountered.** No GitHub read failed; every file listed above was read at ref `3b33d6a6` (or, for the old-head comparison, at `1f00f6b4`). Nothing was re-checked on staging, per instructions.
- **Dynamic content:** hub names, organisation names, listing titles, article titles, shift details and prices are API-driven; the verbatim copy in this manifest is the static shell copy only. Do not invent specimen listings, shifts, articles or prices — use the staging facts given (1 shift, 4 profiles) or clearly-marked placeholders.
