# ChemistTasker Visual System

Companion to [`FRONTEND_GOLDEN_RULES.md`](FRONTEND_GOLDEN_RULES.md) (how the product **behaves**). This document is how the product **looks**, for Vite (authenticated web), Next (public site), Expo (iOS/Android) and the Windows kiosk.

## 0. Authority (read this first)

1. **This document is the visual authority.** The owner appointed the senior frontend/design lead (Claude) to decide the direction on 6 December 2026. Section 0.1 records those decisions and why.
2. **Governing references** (owner-listed in the Golden Rules): the **ChemistTasker UX & Frontend Handbook 2026** (master UX and implementation contract: token layer, persona accents, component tiers, icon system, imagery sources, per-surface direction) and the **Phase 4 Final Polish Playbook V2**. This document applies them visually; where it is silent, the handbook rules.
3. **Reference inputs, not decisions:** brand identity v1/v2 and its "Set A" proposal (`brand/`, from branch `brand-assets-20261206`), the Figma files (built on an older `main`, so out of date), `DESIGN_DECISIONS.md`, `landing_lightweight/BRAND-DESIGN-GUIDE.md`, `IMPECCABLE_UI_UX_RULES.md`, Dot's Phase 4 visual direction and captures. Their "DECIDED" labels are not owner decisions. Where this document is silent, the identity's component specs (§8) are the default to follow, adjusted by section 0.1.
4. Business behaviour stays with the backend and Shared Core; behaviour and copy with the Golden Rules. The owner freeze on the public Talent Board and Job Board stays (correctness, safety and accessibility fixes only).

## 0.1 Design decisions (senior lead, 6 December 2026)

| # | Decision | Taken from | Why |
| --- | --- | --- | --- |
| D1 | **Brand colours are the handbook-approved values:** navy `#06214A`, violet `#5222B8`, magenta `#D600C8` (text `#C000B4`), cyan `#00BDD2`, blue `#008DDB` (text `#0369A1`). The logo artwork keeps its own pixel colours. | UX & Frontend Handbook 2026 (token layer) + current code | The handbook is the approved master contract; these values already ship in Vite, Next and Expo and are covered by a Shared Core test. The logo-pixel set (from the unaccepted brand branch) differs only subtly and would churn every client for no user benefit. |
| D2 | **Violet is the action colour; navy is identity.** Primary buttons, selected controls and active tabs use violet `#5222B8`; navy carries headings, the logo, brand panels and the app chrome. | Current product + logo (the Rx violet) | Separates "this is ChemistTasker" (navy) from "you can act here" (violet), so the one primary action is always findable. All-navy buttons on a navy-led interface read as generic enterprise software and blur actions into chrome. It also keeps the product recognisable and avoids churning every screen Dot has already verified. Persona marks stay small (dots, chips), so violet doing both jobs does not confuse. |
| D3 | **Composition is navy and white, flat, one accent per section** (Set A's good idea): white cards on a flat light page, one navy summary panel per overview, one logo-quadrant colour per section. | Identity proposal | Calm, clinical and premium; gives colour meaning instead of decoration. |
| D4 | **Gradient bands, ambient washes and orbit art are retired** on dashboards and mobile (including `BrandBanner` and the mobile `#061B54 → #361E82 → #60146D` band). | Identity proposal + agy review | They are the main source of the "AI look" agy flagged. |
| D5 | **Text:** headings navy `#06214A`, body ink `#16283F`, secondary `#475569`, tertiary `#64748B`. **Links are blue `#0369A1`** (underline on hover). | Identity proposal | Body ink is easier on the eye than navy for long reading. Blue links stay distinct from violet buttons. |
| D6 | **Focus is a double ring:** 2 px white inner + 3 px `#0369A1` outer. | Identity proposal | It stays visible on white, navy panels and photos alike. |
| D7 | **Type:** Inter (text) + Outfit (display). Outfit **600** for all product headings and titles; Outfit 700 only for marketing display on Next. | Code + identity | 600 holds hierarchy in dense dashboards without heaviness and loads one fewer weight in the app. |
| D8 | **Shape:** controls 10 px, web cards 12 px, dialogs and panels 16 px, mobile cards 20 px, sheets 24 px. Cards have no shadow at rest; one soft shadow on hover or for floating layers. | Identity proposal | Tighter radii read precise and premium; the current 20 px web cards feel soft and templated. |
| D9 | **Inputs use a `#64748B` boundary** (4.76:1). | Identity proposal | Meets the 3:1 control-boundary rule the current light borders fail. |
| D10 | **Motion:** 100 / 150 / 200 / 300 ms, ease-out, no bounce or spring; reduced motion respected. | Identity proposal | Matches the calm, professional character. |
| D11 | **Logo: the real ChemistTasker logo only.** The vector trace of `official-logo.png` (ChemistTasker_Front `feat/brand-logo-vector`), filled with the logo's own pixel colours (artwork, not UI tokens). Horizontal (no tagline) for product UI; the full logo with tagline for large and marketing use. The `brand/logo-kit` SVG redraw is **rejected**: its wordmark is set in a generic font and is not our logo. | Front vector kit | It is the actual mark (rounded geometric wordmark, bottle, Rx), and the tagline is unreadable at product sizes. |
| D12 | **Dark mode is designed, not inverted:** page `#08111F`, surface `#101A2D`, text `#EAF1FF`, muted `#A9B8D3`, action `#AA81E9` with dark text. | Current themes + identity | Keeps the existing, already-tuned dark palette and gives violet a legible dark counterpart. |

## 1. The look in one paragraph

Navy and white, calm and practical: navy headings, navy logo and brand panels; white cards on a flat light page; violet for the one thing to do next; one logo-quadrant colour per section as an accent. Dates, times, places and rates come first. Real pharmacy photography carries the warmth. Nothing bounces, glows or performs. *"A pharmacist who has done the shift before."*

## 2. Foundations (summary)

| Area | Value | Identity ref. |
| --- | --- | --- |
| Brand colours (D1) | Navy `#06214A`, Violet `#5222B8`, Magenta `#D600C8`, Cyan `#00BDD2`, Blue `#008DDB` | Handbook token layer |
| Primary action (D2) | Violet `#5222B8`, hover `#43199B`, pressed `#370187`, white text (9.2:1) | — |
| Secondary action | White, 1.5 px navy `#06214A` border, navy text | §8.1 |
| Text | Headings navy `#06214A`; body ink `#16283F`; secondary `#475569`; tertiary `#64748B` | §4.1 |
| Links | Blue text `#0369A1`, underline on hover (dark mode `#7DD3FC`) | §3.3, §4.1 |
| Surfaces | Page `#F7F9FC`, section `#F6F8FA`, card `#FFFFFF`, selected `#EAF0F7` | §4.1 |
| Borders | Decorative `#D9E2EC`; seen dividers `#94A3B8`; **inputs `#64748B`** (3:1 boundary) | §4.1, §4.3 |
| Status | Success `#0F6B3A`/`#E6F4EA`, danger `#B42318`/`#FDECEA`, warning `#8A6D00`/`#FEF6D8`, available `#007A8A`/`#E6F7F8` | §4.1, §8 |
| Persona accents | Owner/admin navy, pharmacist violet, other staff magenta (text `#C000B4`), explorer teal (text `#007A8A`), organisation blue (text `#0369A1`) | §4.2 |
| Focus | **Double ring**: 2 px white inner + 3 px `#0369A1` outer, contiguous | §4.1, §10 |
| Type (D7) | Outfit 600 product headings and titles (700 marketing display only); Inter 400 body, 600 labels; scale `display-xl` 56/60 to `label-sm` 12/16 | §3 |
| Radius | Web: 8 / 10 controls / **12 cards** / 16 dialogs / pill; mobile: cards 20, controls 12, sheet 24 | §4.1, §8 |
| Shadow | One shadow `0 1px 2px rgba(2,31,76,.08), 0 4px 16px rgba(2,31,76,.08)` plus hover; cards show it only on hover or elevation | §4.1, §8.3 |
| Motion | 100 / 150 / 200 / 300 ms, `ease-out`, no bounce or spring; spinner 800 ms linear | §9 |
| Dark mode (D12) | Page `#08111F`, surface `#101A2D`, text `#EAF1FF`, muted `#A9B8D3`, action `#AA81E9` with `#08111F` text | §4.5 |

The machine-readable version is [`design-tokens/`](../../design-tokens/README.md) (section 9).

## 3. Logo

Use the real logo only (D11): SVGs in `frontend_web/public/assets/brand/` and `frontend_web/landing_next/public/assets/brand/`, traced from `frontend_web/public/assets/official-logo.png` and filled with the logo's pixel colours. Do not use the `brand/logo-kit` SVG redraws (wrong wordmark). Its exact-pixel PNG masters are acceptable for raster needs (email, documents, social).

| Where | File |
| --- | --- |
| Product headers on light (web shell, auth) | `chemisttasker-logo-horizontal.svg` |
| Product headers on navy or dark (dark masthead, navy panels) | `chemisttasker-logo-horizontal-on-dark.svg`; **never a white box behind the logo** |
| Large and marketing use, with tagline | `chemisttasker-logo.svg` / `chemisttasker-logo-on-dark.svg` |
| Small spaces, collapsed sidebar, app loading, favicon | `chemisttasker-symbol.svg` / `chemisttasker-symbol-on-dark.svg` |
| Illustration vocabulary only | `part-bottle`, `part-rx`, `part-check`, `part-squares`, `wordmark`, `tagline` |

Lockup minimum 120 px wide (below that, the symbol). Never redraw, recolour, stretch, crop, outline or add effects. Product UI uses the lockup without the tagline (D11). The authoritative social profile image is `brand/social-launch-pack/profiles/youtube-profile-original.png` (see `brand/README.md`).

## 4. Composition rules (Set A applied to product screens)

- **One look everywhere.** Navy and white with one quadrant colour per section (D3); no gradient bands on dashboards or mobile (D4).
- **Brand grounds:** a dashboard may open with one navy panel (welcome or summary) using the reversed lockup or `#E6F2FF` text; everything else is white cards on the light page.
- **The page canvas is flat.** No ambient radial or blurred washes behind pages or cards.
- **Facts first:** date, time, place and rate lead every shift and booking surface, in tabular figures.
- **One primary (violet) action per screen region** (D2); secondary (navy outline) and ghost buttons for the rest.

## 5. Components

Use the identity's §8 component specs (buttons, text field, select, checkbox/radio, date/time picker, forms and errors, Section/Shift/Talent/Feature cards, web top bar, dialog, bottom sheet, confirm dialog, toast, segment tabs, status pills, avatar) as the default anatomy, **with section 0.1 applied** (violet primary button, Outfit 600 titles, 12 px web cards). This document adds:

**No-dead-end notice card (NA01 anatomy).** For empty, error, offline, denied, expired and success states: status icon → title (what happened, in plain words) → one sentence (what it means) → **a working primary action** → optional secondary action. Same anatomy on Vite, Next and Expo; errors keep the user's input on screen.

**KPI tile.** Icon, label (`label-md`), value (`headline-sm`, tabular figures), and a one-line subtitle of the same kind across the strip (e.g. "awaiting review", "next 7 days"). The whole tile is the link; no duplicate "View…" text. Four across at 1024 px and wider, two across at 361–1023 px, one column at 360 px and below; never break a word mid-letter.

**Phone masthead (Vite under 480 px).** One 56 px row (symbol or lockup at minimum size, menu, notifications, avatar) plus a 44 px full-width pharmacy/workspace strip; search and theme toggle move into the menu. The pharmacy name shows at least 16 characters.

**Avatar.** Initials meet 4.5:1 in both themes: white on navy `#06214A` (light), `#08111F` on `#AA81E9` (dark), or the photo when available.

**Skeletons and slow states.** Skeletons mirror the final layout; after 8 s show a plain "still working" message with a way out (S05).

**Breakpoints.** Consolidate on the existing deliberate breakpoints (1250 / 1050 / 980 / 780 / 380 px) with component-level collapse rules; do not add new ones (handbook).

**Public personas.** Keep the full public persona set (Owner, Manager, Pharmacist, Locum Pharmacist, Assistant, Technician, Intern, Student, Junior Staff); never trim it to match a simpler mockup (handbook).

## 6. Imagery and illustration

Photography sources follow the handbook (commissioned Australian pharmacy photography first; licensed stock with releases tracked). Follow the social pack rules (`brand/social-launch-pack/README.md`, `aussie-pharmacy-visual-bible.md`): real Australian pharmacy scenes with meaning; pharmacists in the white short-sleeved mandarin-collar tunic with name badge and dark trousers (never a long white coat); no big logo, website address or text burned into photos; persona portraits are illustrative, never testimonials or real users. Text over photos sits on a navy scrim (`rgba(2,31,76,.5)` or stronger).

Fallback covers (Hub, profile) use a navy brand ground with the reversed symbol and simple pharmacy linework in white plus one quadrant colour, at the same height as the photo they replace. Never a blank band, and never a stock photo pretending to be the pharmacy.

## 7. Platform expressions

| Platform | Expression |
| --- | --- |
| **Vite (dashboards)** | Efficient and calm: `headline-md` page titles, white cards, one navy summary panel per overview, compact density for rosters and tables on desktop. |
| **Next (public site)** | The most expressive surface: `display-xl` heroes, real photography, the navy-and-white Set A rhythm with one quadrant colour per section. Talent Board and Job Board keep their current design. Fast first paint and SEO first. |
| **Expo (iOS/Android)** | Native, not a shrunken website: native stack navigation and gestures, bottom sheets for every dialog and select (identity §8), large titles where the platform uses them, haptics on confirmations, Dynamic Type / font scale respected, 44 pt (iOS) / 48 dp (Android) hit areas, safe areas. Same tokens through `constants/tokens.ts`; its non-brand persona palette is replaced (identity §4.2). |
| **Windows kiosk** | Shared counter at arm's length, possibly gloved: 56 px targets, body 18 px or larger, very high contrast, light theme, no hover-only controls, online/offline status always visible. |

## 8. Banned patterns (the "AI look"): P2 findings

1. Ambient radial or blurred colour washes behind pages or cards.
2. Generic decorative shapes: orbs, rings, orbit lines, glowing plus signs, blobs, sparkles.
3. Gradient bands, gradient buttons or gradient text (D4).
4. Centred hero + three identical feature cards as a default layout.
5. Everything in shadowed rounded cards; cards inside cards.
6. Emoji as icons; mixed icon families (Lucide only).
7. Low-contrast grey-on-grey text, or text under 12 px.
8. Stock imagery that is not Australian pharmacy work, or that pretends to be the user's workplace; long white coats.
9. Placeholder copy, fake metrics, decorative "New!" or "AI" badges.
10. Glassmorphism, neumorphism, heavy blur or 3D in working screens.
11. Bounce, spring, overshoot, repeated pulsing or attention animations.
12. The logo in a white box on a dark surface, or any redrawn or recoloured logo (including the `brand/logo-kit` SVG redraws).

## 9. Tokens (how this reaches code)

1. **Source:** [`design-tokens/`](../../design-tokens/README.md). `build-tokens.mjs` generates DTCG `chemisttasker.tokens.json`, `theme.css` and `contrast-report.md` from section 0.1 (handbook brand colours, OKLCH ramps, light and dark roles, type, radius, shadow and motion). The build fails on any contrast regression.
2. **Shared Core** `CHEMISTTASKER_BRAND` keeps the handbook values (D1) and becomes the typed export of the token source.
3. **Vite** maps the tokens onto its existing `--ct-*` variables in `sleekTheme.tsx`; **Next** imports `theme.css` (and `public/theme.ts`); **Expo** derives `constants/tokens.ts`.
4. A contract test compares the three clients' resolved values with the token source so drift fails CI.

**Known drift to correct** (audit of 6 December 2026 against section 0.1): gradient banners (`BrandBanner`, the mobile band) → a flat navy panel; ambient radial washes in `DashboardShell` and `DashboardTopShell` → flat page; raster and white-box logos → the real-logo SVGs (horizontal on light, horizontal-on-dark on dark); web card radius 20 → 12; single violet focus ring → double ring; input borders → `#64748B`; unreadable light-mode avatar initials → white on navy; Expo non-brand persona palette → the canonical map; Expo error and empty cards → the NA01 anatomy.

Intentional visual changes alter the Windows appearance baselines (`frontend_web/e2e/frontend-appearance.spec.mjs`); each visual batch updates its baselines deliberately and says so.

## 10. Severities and measurable targets

| Severity | Meaning | Examples |
| --- | --- | --- |
| **P1** | Blocks or misleads the user, breaks trust. Fix before acceptance. | Missing essential next action (NA01), false success or wrong status, inaccessible primary action, essential text below 3:1, another account's data shown. |
| **P2** | Noticeable quality or consistency loss. Fix in the batch. | Missing required state (S01–S10), banned pattern, component anatomy differs across platforms, contrast below target on secondary text or controls, broken at 320 px or 200% text. |
| **P3** | Polish. | Off-scale spacing, minor alignment, copy that could be shorter. |

**Accessibility (identity §10, WCAG 2.2 AA):** text 4.5:1 (large 3:1); input boundaries, focus rings and meaningful icons 3:1; touch targets 44 px web, 44 pt iOS, 48 dp Android, 56 px kiosk; full keyboard operation with the double focus ring; labels for every control; usable at 320 px and at 200% text.
**Performance:** first dashboard view interactive in under 2.5 s on a mid-range phone over 4G; layout shift under 0.1; interaction feedback under 200 ms; images sized to their slot and lazy below the fold; no new motion or 3D dependency without owner approval.

## 11. Visual definition of done

**Every screen change (must pass):** tokens only (no raw values), banned patterns absent, light and dark checked, 320 / 390 / 1440 widths (kiosk 1280), contrast and focus targets met, logo rules followed, identity §8 anatomy matched with section 0.1 applied.

**Once per screen family:** before/after captures (`frontend_web/e2e/visual-capture.spec.mjs`, opt-in via `CT_VISUAL_CAPTURE_DIR`), an independent agy review with four separate judgements (functional usability, visual sophistication, brand personality, emotional appeal), Vite/Next/Expo parity, and appearance baselines updated deliberately.
