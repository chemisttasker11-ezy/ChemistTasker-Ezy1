# ChemistTasker Visual System

The companion to [`FRONTEND_GOLDEN_RULES.md`](FRONTEND_GOLDEN_RULES.md). The golden rules define how the product **behaves**; this document defines how it **looks**, so "premium" can be checked like NA01. It applies to Vite (authenticated web), Next (public site), Expo (iOS/Android) and the Windows kiosk.

**Authority.** Business behaviour: backend and Shared Core. Behaviour and copy: Golden Rules. Visual: this document, which consolidates and supersedes conflicting values in `landing_lightweight/BRAND-DESIGN-GUIDE.md`, `DESIGN_DECISIONS.md` and `IMPECCABLE_UI_UX_RULES.md`. Those remain the history of why decisions were made. The owner freeze on the public Talent Board and Job Board stays: their look does not change.

**Sources consolidated (6 December 2026):** the vector brand kit (ChemistTasker_Front `feat/brand-logo-vector`, `b6f915b`), the brand design guide, `shared-core` `CHEMISTTASKER_BRAND`, Vite `brandTheme.ts` and `sleekTheme.tsx`, Expo `constants/tokens.ts`, `DESIGN_DECISIONS.md`, the Phase 4 visual direction (one family, three expressions), Dot's 54 curated Phase 4 captures and the independent agy review, plus the Design System, Brand, UI Styling, Impeccable and UI UX Pro Max skills.

---

## 1. Brand character

**Calm, connected, human, pharmacy-first.** A trustworthy clinical tool with warmth: light surfaces, navy authority, confident violet actions, small magenta and cyan sparks. It should feel like a well-run pharmacy: organised, bright, personal.

**One family, three expressions** (kept from the Phase 4 direction):
- **Owner:** precision with warmth. Operations first, a pharmacy-specific illustration, one immediate action.
- **Worker:** a calm shift cockpit. The confirmed commitment is the focal point; applied and prospective work stay separate.
- **Pharmacy Hub:** social, with scope readable at a glance. Real pharmacy photography wins; a branded cover when there is none.

## 2. Brand assets

The vector kit lives in `frontend_web/public/assets/brand/` and `frontend_web/landing_next/public/assets/brand/` (Expo can use the same SVGs via `react-native-svg`).

| Asset | Use |
| --- | --- |
| `chemisttasker-logo.svg` | Stacked logo on light surfaces (auth, splash, marketing). |
| `chemisttasker-logo-on-dark.svg` | Stacked logo on navy or dark surfaces. |
| `chemisttasker-logo-horizontal.svg` | App shells and headers on light surfaces. |
| `chemisttasker-symbol.svg` / `-on-dark.svg` | Collapsed sidebar, app icon contexts, avatars of the platform itself, below 120 px logo width. |
| `wordmark.svg`, `tagline.svg` | Marketing compositions only. |
| `part-bottle(-white)`, `part-rx`, `part-check(-navy)`, `part-squares` | The illustration vocabulary (section 9). |

Rules: never redraw, stretch, recolour, crop, outline or place the logo inside a white box. On dark surfaces always use the `-on-dark` variant on the surface itself. Clear space on every side is at least the height of the bottle's cap. Minimum widths: full logo 120 px, symbol 24 px. The raster `official-logo.png` / `clipsnap-*.png` files are retired from shells once the SVGs are wired.

## 3. Colour

Three layers (Design System skill): **primitive** (raw brand values) → **semantic** (purpose) → **component** (e.g. `--ct-button-primary-bg`). Code uses semantic or component tokens only; no raw hex in screens.

### 3.1 Primitives (do not change)
| Name | Value | Notes |
| --- | --- | --- |
| Navy | `#06214A` | Identity and primary text. |
| Violet | `#5222B8` | Primary actions and active controls. |
| Violet deep | `#3C18A8` | Links, active nav, figures, focus (AA on white). |
| Magenta | `#D600C8` | Small accents only. As text use `#C000B4` (AA). |
| Cyan | `#00BDD2` | Network and highlight accents; never body text on white. |
| Blue | `#008DDB` | Secondary accent; as text use `#0369A1` (AA). |
| Mist | `#F5F8FC` | Light page canvas. |

### 3.2 Semantic roles
| Role | Light | Dark |
| --- | --- | --- |
| `page-bg` | `#F5F8FC` (mist, flat) | `#08111F` (flat) |
| `surface` | `#FFFFFF` | `#101A2D` |
| `surface-raised` | `#FFFFFF` + elevation 1 | `#142036` |
| `surface-subtle` | `#F7F8FC` | `rgba(255,255,255,0.03)` |
| `text-primary` | `#06214A` | `#EAF1FF` |
| `text-secondary` | `#59677E` | `#A9B8D3` |
| `text-muted` (non-essential only, ≥4.5:1) | `#63708C` | `#8E9BB5` |
| `border` | `#E6EAF2` | `rgba(148,163,184,0.24)` |
| `border-strong` (control boundaries, ≥3:1 on every light surface) | `#818EA6` | `#5A6884` |
| `action-primary` | `#5222B8`, hover `#43199B` | `#8B6CF0`, hover `#A08AF3` |
| `link` / `accent-strong` | `#3C18A8` | `#B9A5F5` |
| `focus` | `#3C18A8` | `#B9A5F5` |
| `on-action` | `#FFFFFF` (9.2:1 on violet) | `#0B0F1F` on `#8B6CF0` (5.0:1); white on `#8B6CF0` is only 3.8:1, so not for text |
| Status success / warning / danger / info (fg on bg) | `#17663A`/`#E4F5EA`, `#8A4B00`/`#FDF0D9`, `#B42318`/`#FDE8E7`, `#0369A1`/`#E7F0FF` | `#8EE0B3`, `#F6C77E`, `#F7A39B`, `#8CC6F5` on 18% tints |
| Tones (icon tiles, persona soft fills) | existing `--ct-tone-*` | existing dark values |

Persona accents stay as `CHEMISTTASKER_PERSONA_BRAND` (identity, never status).

### 3.3 Colour usage rules
- Violet means "you can act here". Navy means "this is ChemistTasker / this is important". Do not use violet for decoration or navy for buttons.
- Magenta and cyan are accents: at most one accent area per viewport besides persona marks.
- Status always pairs colour with an icon and words. Never colour alone.
- **No ambient canvas washes.** The page canvas is flat; colour lives in purposeful areas (banner, tiles, status).
- Gradients only in branded banners and hero areas: navy → violet → blue, as `DESIGN_DECISIONS` sampled. Never on controls, cards, tables or whole pages.

## 4. Typography

Fonts load locally: **Outfit 500/600** (display) and **Inter 400/500/600** (functional). No other weights or families.

| Token | Font | Size / line-height | Weight | Tracking | Use |
| --- | --- | --- | --- | --- | --- |
| `display` | Outfit | 40/44 (Next marketing up to 56/60) | 600 | −0.035em | Marketing hero only. |
| `h1` | Outfit | 30/36 (mobile 26/32) | 600 | −0.03em | One per page (page purpose, golden rule 4). |
| `h2` | Outfit | 22/28 | 600 | −0.02em | Section headings. |
| `h3` | Outfit | 18/24 | 500 | −0.01em | Card titles. |
| `body-lg` | Inter | 16/24 | 400 | 0 | Lead text, kiosk body. |
| `body` | Inter | 15/22 (mobile 16/24) | 400 | 0 | Default UI text. |
| `body-sm` | Inter | 13/18 | 400 | 0 | Secondary details. |
| `label` | Inter | 13/16 | 500 | 0 | Form labels, chips, table headers. |
| `caption` | Inter | 12/16 | 500 | 0.01em | Timestamps, meta. Never below 12. |
| `figure` | Inter (tabular) | 28/32 | 600 | −0.01em | KPI values, money. |
| `button` | Inter | 15/20 | 600 | 0 | All buttons, sentence case. |

Rules: sentence case everywhere (no ALL CAPS except 11–12 px group labels at +0.06em). Money and times use tabular figures. `word-break: normal` with `overflow-wrap: anywhere` only on long identifiers; never break normal words mid-letter. Support text scaling to 200% (web zoom, Dynamic Type, Android font scale) without clipping or overlap.

## 5. Space and layout

- **Spacing scale (4-point):** 4, 8, 12, 16, 20, 24, 32, 40, 48, 64. Nothing else.
- **Card padding:** 16 mobile, 20 tablet, 24 desktop. **Gap between cards:** 16 mobile, 24 desktop.
- **Section rhythm:** 32 between dashboard sections, 64–96 on marketing pages only.
- **Page width:** dashboards fluid up to 1440 content width with 24/32 side padding; reading content (forms, settings, articles) max 720.
- **Grid:** 4 columns mobile, 8 tablet, 12 desktop. KPI strips: 4 across ≥1024, 2 across 361–1023, 1 column ≤360.
- **Density:** comfortable by default; tables and rosters may use a compact density (row height 40) but never below 44 px touch targets on touch devices.

## 6. Shape, borders and elevation

| Element | Radius |
| --- | --- |
| Cards, panels, sheets | 16 (24 for hero/banner panels) |
| Dialogs, popovers | 16 |
| Inputs, buttons, chips | 10 (pills only for filter chips and status badges) |
| Avatars, symbol marks | full circle |

- Cards: `surface` + 1 px `border`, **no shadow at rest**. Elevation is reserved for things that float.
- Elevation 1 (hover/raised): `0 8px 24px rgba(6,33,74,0.06)`. Elevation 2 (popover/menu): `0 16px 40px rgba(6,33,74,0.10)`. Elevation 3 (dialog): `0 25px 60px rgba(6,33,74,0.14)`.
- Dark mode: no drop shadows; raise with a lighter surface (`surface-raised`) and a 1 px border.
- Depth comes from layering (banner over canvas, tinted tiles, real imagery), not from stacked shadows.

## 7. Iconography

Lucide outline icons, stroke 1.75, one family across Vite, Next and Expo. Sizes 16 (inline), 20 (default, buttons and nav), 24 (headers, empty states). Icons in tinted tiles: 40 px tile, 20 px icon, `--ct-tone-*` pairs. An icon never replaces a label for a consequential action. No emoji in product UI.

## 8. Components (one anatomy everywhere)

**Buttons.** Primary: solid violet, white text, one per view region (golden rule 4). Secondary: 1 px `border-strong`, `text-primary` text, transparent. Tertiary: text button with an icon in `link` colour, still 44 px tall on touch. Destructive: `danger` solid for the final confirmation only. Heights 40 (desktop) / 44 (touch) / 56 (kiosk). Disabled: `surface-subtle` background, `text-secondary` text, 1 px `border` (≥3:1 boundary, label still readable). Loading keeps the width and shows a spinner plus a verb ("Saving…").

**Focus.** `:focus-visible` = 2 px solid `focus` with 2 px offset, never removed, never clipped (focusable headings get 12 px `scroll-margin-top`). Same ring on Vite, Next and RN Web; native uses the platform focus/highlight.

**Links.** `link` colour, underline on hover and in body text; no unbordered "floating" text CTAs inside cards. A card's action is a tertiary button in the card footer.

**Cards.** Header row (icon tile, `h3` title, optional status badge, optional overflow menu) → body → footer actions. "View all" is a tertiary button with an arrow.

**Status badge.** Pill, `label` type, icon + word, status fg on status bg. Distinct states must look distinct (Sent ≠ Paid ≠ Overdue ≠ Void).

**Notice / error / empty card (NA01 anatomy).** Icon (status colour) → title (what happened, human) → one sentence (what it means) → primary recovery action → optional secondary action. The same anatomy on Vite, Next and Expo. Errors keep the user's entered data visible.

**Skeletons.** Match the final layout's blocks; shimmer at most 1.2 s per cycle, none under reduced motion; after 8 s switch to a "still working" message (S05).

**Inputs.** Persistent label above, 10 radius, 44 px tall, `border-strong` boundary, helper text below, error text with an icon in `danger`. Required vs optional marked in the label ("Optional").

**Tabs.** One pattern at every breakpoint: underline tabs that scroll horizontally on narrow screens (no switching to pills on mobile).

**Avatar.** Initials in white on the persona accent (or `#3B0764` on `#EDE9FE` for the soft variant): ≥4.5:1 in both themes. Photo when available.

**Masthead (Vite).** Desktop: logo (horizontal SVG), page title, pharmacy/workspace selector, search, notifications, avatar. Below 480 px: one 52 px row (logo symbol or horizontal at 112 px, menu, notifications, avatar) plus a 44 px full-width pharmacy/workspace strip. Search and theme toggle move into the menu. The pharmacy name is never truncated to fewer than 16 characters.

**KPI tile.** Icon tile, `label` title, `figure` value, one-line subtitle of the same length and kind across the strip (e.g. "awaiting review", "next 7 days"). The whole tile is the link; no duplicate "View…" text.

## 9. Imagery and illustration

- **Photography:** real pharmacy and team photos where the pharmacy has supplied them, with a 40–60% navy scrim for any text over them. Persona photos are illustrative only (never testimonials or real users).
- **Illustration language:** built from the brand kit parts (bottle, Rx, check, squares) and pharmacy linework (shelves, counter, dispensary), drawn in navy linework with violet/cyan/magenta accent fills, as in the Owner "Pharmacy operations" shelf banner. Worker and Hub fallbacks use the same language (e.g. a shift-calendar and bottle composition for Worker; a counter-and-people composition for Hub).
- **Fallback covers:** when a pharmacy image fails or is missing, show the branded linework cover at the same height. Never a blank band and never a stock photo pretending to be the pharmacy.
- **Empty-state art:** small (96–128 px), linework from the same set; the action matters more than the art.

## 10. Motion

- Routine feedback 150–200 ms, entrances 200–250 ms, `cubic-bezier(0.2, 0, 0, 1)`; exits slightly faster than entrances.
- Animate opacity and transform only. Nothing pulses repeatedly; notifications appear once.
- Motion explains state or navigation (a step completing, a sheet arriving, a status changing), never decoration. GSAP and Lottie are allowed for those explanations on Next and onboarding moments, not for routine dashboard chrome.
- `prefers-reduced-motion` / reduce-motion settings: replace movement with an instant change or a 100 ms fade.
- Kiosk: confirmation feedback only (≤200 ms), no decorative motion.

## 11. Dark mode

Dark is a first-class theme on Vite, Next and Expo (kiosk stays light). Same hierarchy, not inverted colours: flat dark canvas, raised surfaces get lighter, accents shift to their dark values (section 3.2), images keep their colours with a subtle 1 px border, logos use the `-on-dark` variants. Every component state is checked in both themes.

## 12. Platform expressions

| Platform | Expression |
| --- | --- |
| **Vite (dashboards)** | Efficient and calm: dashboard type scale, cards without shadow, one banner per overview, tables and rosters in compact density on desktop. |
| **Next (public site)** | The most expressive surface: marketing scale, photography, the brand gradient in heroes, purposeful GSAP/Lottie for explaining how shifts reach people. Talent Board and Job Board keep their current design. SEO and fast first paint come first. |
| **Expo (iOS/Android)** | Native, not a shrunken website: native stack navigation and gestures, bottom sheets over modals, large titles where the platform uses them, haptics on confirmations, Dynamic Type/font scale respected, safe areas. Same tokens through `constants/tokens.ts`. |
| **Windows kiosk** | Shared counter at arm's length, possibly with gloves: 56 px targets, body 18+, very high contrast, light theme, no hover-dependent controls, clear online/offline status always visible. |

## 13. Banned patterns (the "AI look")

These are P2 findings (section 14):
1. Ambient radial or blurred colour washes behind pages or cards.
2. Generic decorative shapes: floating orbs, rings, orbit lines, glowing plus signs, abstract blobs, sparkles.
3. Centred hero + three identical feature cards as a default layout.
4. Every element in a rounded card with a drop shadow; cards inside cards.
5. Purple-to-pink gradients on buttons, text or whole sections.
6. Emoji as icons; mixed icon families.
7. Low-contrast grey-on-grey text, or text under 12 px.
8. Stock photos or illustrations that do not show pharmacy work, or that pretend to be the user's workplace.
9. Placeholder or "lorem" copy, fake metrics, decorative badges ("New!", "AI") without meaning.
10. Glassmorphism, neumorphism, heavy blur or 3D effects in working screens.
11. Repeated pulsing, bouncing or attention animations.

## 14. Severities and measurable targets

| Severity | Meaning | Examples |
| --- | --- | --- |
| **P1** | Blocks the user, misleads them or breaks trust. Must fix before acceptance. | Missing essential next action (NA01), false success or wrong status, inaccessible primary action, contrast below 3:1 on essential text, data from another account shown. |
| **P2** | Hurts quality or consistency noticeably. Fix in the batch. | Missing required state (S01–S10), banned pattern, inconsistent component anatomy across platforms, disabled/secondary contrast below target, layout broken at 320 px or 200% text. |
| **P3** | Polish. | Spacing off-scale, minor alignment, copy that could be shorter. |

**Accessibility targets:** WCAG 2.2 AA. Text 4.5:1 (large text 3:1); control boundaries, focus rings and meaningful icons 3:1; touch targets 44×44 (kiosk 56); full keyboard operation with visible focus; screen-reader labels on every control; usable at 320 px width and at 200% text.

**Performance targets:** interactive in under 2.5 s on a mid-range phone over 4G for the first dashboard view; cumulative layout shift under 0.1; interaction responses under 200 ms; images sized to their slot and lazy below the fold; no new runtime dependency for motion or 3D without owner approval.

## 15. Token implementation (how this reaches code)

0. **Token source:** [`design-tokens/`](../../design-tokens/README.md), generated by `build-tokens.mjs` from `docs/brand-guidelines.md` (DTCG JSON, `theme.css`, contrast report; the build fails on any contrast regression).
1. **Shared Core** exposes those tokens as a typed module (extending `CHEMISTTASKER_BRAND`) for the three clients.
2. **Vite** maps it to the existing `--ct-*` CSS variables in `sleekTheme.tsx` (the current names stay; values align to section 3.2).
3. **Next** reads the same values in its theme/globals.
4. **Expo** derives `constants/tokens.ts` from the same set.
5. A small contract test compares the three clients' resolved values against Shared Core so drift fails CI.

**Known drift to correct** (from the 6 December audit): Vite page canvas `#F7F9FC` → mist `#F5F8FC`; Vite text primary `#06123A` → navy `#06214A`; Vite secondary text `#5E6B8D` → `#59677E`; card radius 20 → 16 (24 for banners); ambient radial washes in `DashboardShell` and `DashboardTopShell` removed; `BrandBanner` orbit circles replaced with brand-kit linework; light-mode avatar initials made white; raster logos replaced with the SVG kit (on-dark variant on dark mastheads); Expo error and empty cards aligned to the NA01 anatomy; disabled-control contrast raised.

Intentional visual changes will change the Windows appearance baselines (`frontend_web/e2e/frontend-appearance.spec.mjs`). Each visual batch updates its baselines deliberately and says so in its PR note.

## 16. Visual definition of done

**Every screen change (must pass):** tokens only (no raw values), banned patterns absent, both themes checked, 320/390/1440 widths checked (kiosk 1280), contrast and focus targets met, logo rules followed.

**Once per screen family:** before/after captures (`frontend_web/e2e/visual-capture.spec.mjs`), an independent agy review with four separate judgements (functional usability, visual sophistication, brand personality, emotional appeal), Vite/Next/Expo parity checked, and appearance baselines updated deliberately.

## Appendix: verified contrast (computed, WCAG relative luminance)

| Pair | Ratio |
| --- | --- |
| text-primary `#06214A` on white | 15.9 |
| text-secondary `#59677E` on white / mist / disabled bg `#F7F8FC` | 5.7 / 5.4 / 5.4 |
| text-muted `#63708C` on white | 5.0 |
| border-strong `#818EA6` on white / mist | 3.3 / 3.1 |
| border-strong dark `#5A6884` on `#101A2D` | 3.1 |
| link and focus `#3C18A8` on white | 11.1 |
| focus dark `#B9A5F5` on `#101A2D` | 8.1 |
| white on violet `#5222B8` | 9.2 |
| `#0B0F1F` on dark action `#8B6CF0` | 5.0 |
| avatar soft `#3B0764` on `#EDE9FE` | 12.6 |
| text-secondary dark `#A9B8D3` / text-muted dark `#8E9BB5` on `#101A2D` | 8.7 / 6.2 |
| warning `#8A4B00` on `#FDF0D9` / danger `#B42318` on `#FDE8E7` | 6.0 / 5.6 |
