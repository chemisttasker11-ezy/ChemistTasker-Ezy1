# ChemistTasker Visual System

Companion to [`FRONTEND_GOLDEN_RULES.md`](FRONTEND_GOLDEN_RULES.md) (how the product **behaves**). This document is how the product **looks**, for Vite (authenticated web), Next (public site), Expo (iOS/Android) and the Windows kiosk.

## 0. Authority (read this first)

1. **Brand identity v2, Set A "Checked, in navy": [`brand/chemisttasker-brand-identity.md`](../../brand/chemisttasker-brand-identity.md).** Owner decisions of 1 December 2026 (§§20–22): fonts Inter + Outfit; **logo-pixel colour values** are the tokens; **Set A navy replaces the purple/magenta gradient look across the dashboard**. Its colour system (§4), type system (§3), logo usage (§5), icons (§6), imagery (§7), the component specs (§8), motion (§9) and accessibility (§10) are binding.
2. **Figma, built from that identity:** "ChemistTasker — Public" (`vEWO5rnUbT3nrjBQsH99TY`) and "ChemistTasker — Dashboard + Mobile" (`v27mvg0NQIkUEWwxCAz7jG`), with the violet scale re-derived around `#421CAD` ([`brand/figma/violet-scale.md`](../../brand/figma/violet-scale.md)). The older purple Figma file (`m4xv4a7c2wruhlYK4RyCXe`) is superseded for visual direction.
3. **This document** adds what the identity leaves to implementation: the token pipeline, the no-dead-end card anatomy, shell and KPI rules, platform expressions, banned patterns, severities, targets and the visual definition of done.
4. Business behaviour stays with the backend and Shared Core; behaviour and copy with the Golden Rules. The owner freeze on the public Talent Board and Job Board stays (correctness, safety and accessibility fixes only).

Where `DESIGN_DECISIONS.md`, `landing_lightweight/BRAND-DESIGN-GUIDE.md` or `IMPECCABLE_UI_UX_RULES.md` disagree with the identity (for example the old code colours `#06214A` / `#5222B8`, violet buttons, the purple gradient banner, 20 px web cards, Outfit 500 only), **the identity wins**; those files remain the history.

## 1. The look in one paragraph

Navy and white, calm and practical: navy headings, navy primary buttons and navy brand grounds; white cards on a light page; one logo-quadrant colour per section as an accent; violet only as the pharmacist / talent accent. Dates, times, places and rates come first. Real pharmacy photography carries the warmth. Nothing bounces, glows or performs. *"A pharmacist who has done the shift before."*

## 2. Decided foundations (summary; the identity has the full tables)

| Area | Decided value | Identity |
| --- | --- | --- |
| Brand colours (logo pixels) | Navy `#021F4C`, Violet `#421CAD`, Magenta `#CD06BA`, Teal `#01C2D9`, Blue `#028DE0` | §4, §21 |
| Primary action | Navy `#021F4C`, hover `#0B2A5B`, pressed `#011633`, white text | §4.1, §8.1 |
| Text | Headings navy `#021F4C`; body ink `#16283F`; secondary `#475569`; tertiary `#64748B` | §4.1 |
| Links | Blue text `#0266B3`, underline on hover (dark mode `#7DD3FC`) | §3.3, §4.1 |
| Surfaces | Page `#F7F9FC`, section `#F6F8FA`, card `#FFFFFF`, selected `#EAF0F7` | §4.1 |
| Borders | Decorative `#D9E2EC`; seen dividers `#94A3B8`; **inputs `#64748B`** (3:1 boundary) | §4.1, §4.3 |
| Status | Success `#0F6B3A`/`#E6F4EA`, danger `#B42318`/`#FDECEA`, warning `#8A6D00`/`#FEF6D8`, available `#007A8A`/`#E6F7F8` | §4.1, §8 |
| Persona accents | Owner/admin navy, pharmacist violet, other staff magenta (text `#C000B4`), explorer teal (text `#007A8A`), organisation blue (text `#0266B3`) | §4.2 |
| Focus | **Double ring**: 2 px white inner + 3 px `#0266B3` outer, contiguous | §4.1, §10 |
| Type | Outfit 700 display/headlines, 600 titles; Inter 400 body, 600 labels; scale `display-xl` 56/60 to `label-sm` 12/16 | §3 |
| Radius | Web: 8 / 10 controls / **12 cards** / 16 dialogs / pill; mobile: cards 20, controls 12, sheet 24 | §4.1, §8 |
| Shadow | One shadow `0 1px 2px rgba(2,31,76,.08), 0 4px 16px rgba(2,31,76,.08)` plus hover; cards show it only on hover or elevation | §4.1, §8.3 |
| Motion | 100 / 150 / 200 / 300 ms, `ease-out`, no bounce or spring; spinner 800 ms linear | §9 |
| Dark mode | Theme-owned: page `#08111F`, surface `#101A2D`, text `#EAF1FF`, muted `#A9B8D3`, dark primary `#AA81E9` | §4.5 |

The machine-readable version is [`design-tokens/`](../../design-tokens/README.md) (section 9).

## 3. Logo

Use the decided logo kit only: SVGs in `frontend_web/public/assets/brand/` and `frontend_web/landing_next/public/assets/brand/` (copied from `brand/logo-kit/`; PNG masters and social sizes are listed in the kit README).

| Where | File |
| --- | --- |
| Light surfaces (headers, auth, web) | `chemisttasker-lockup-transparent.svg` |
| Navy or dark surfaces (dark masthead, navy panels) | `chemisttasker-lockup-reversed-transparent.svg`; **never a white box behind the logo** |
| Small spaces, collapsed sidebar, app loading | `chemisttasker-symbol.svg` / `chemisttasker-symbol-reversed.svg` |
| Under 32 px, favicon | `chemisttasker-symbol-simplified.svg`, `favicon.svg` |
| Single-colour contexts | `*-one-colour-navy.svg` / `*-one-colour-white.svg` |

Lockup minimum 120 px wide (below that, the symbol). Never redraw, recolour, stretch, crop, outline or add effects. The tagline is removed from the lockup by decision. The authoritative social profile image is `brand/social-launch-pack/profiles/youtube-profile-original.png` (see `brand/README.md`).

## 4. Composition rules (Set A applied to product screens)

- **One look everywhere.** Navy and white with one quadrant colour per section; no purple/magenta gradient bands on dashboards or mobile (the old mobile band `#061B54 → #361E82 → #60146D` is retired).
- **Brand grounds:** a dashboard may open with one navy panel (welcome or summary) using the reversed lockup or `#E6F2FF` text; everything else is white cards on the light page.
- **The page canvas is flat.** No ambient radial or blurred washes behind pages or cards.
- **Facts first:** date, time, place and rate lead every shift and booking surface, in tabular figures.
- **One primary (navy) action per screen region**; secondary and ghost buttons for the rest (identity §8.1).

## 5. Components

Identity §8 specifies the buttons (Primary, Secondary, Ghost, Danger, Danger secondary, Success, Icon), text field, select, checkbox/radio, date/time picker, form layout and errors, cards (Section, Shift, Talent, Feature), web top bar, dialog, bottom sheet, confirm dialog, toast, segment tabs, status pills, avatar and more. Build those exactly. This document adds:

**No-dead-end notice card (NA01 anatomy).** For empty, error, offline, denied, expired and success states: status icon → title (what happened, in plain words) → one sentence (what it means) → **a working primary action** → optional secondary action. Same anatomy on Vite, Next and Expo; errors keep the user's input on screen.

**KPI tile.** Icon, label (`label-md`), value (`headline-sm`, tabular figures), and a one-line subtitle of the same kind across the strip (e.g. "awaiting review", "next 7 days"). The whole tile is the link; no duplicate "View…" text. Four across at 1024 px and wider, two across at 361–1023 px, one column at 360 px and below; never break a word mid-letter.

**Phone masthead (Vite under 480 px).** One 56 px row (symbol or lockup at minimum size, menu, notifications, avatar) plus a 44 px full-width pharmacy/workspace strip; search and theme toggle move into the menu. The pharmacy name shows at least 16 characters.

**Avatar.** Initials meet 4.5:1 in both themes: white on navy `#021F4C` (light), `#08111F` on `#AA81E9` (dark), or the photo when available.

**Skeletons and slow states.** Skeletons mirror the final layout; after 8 s show a plain "still working" message with a way out (S05).

## 6. Imagery and illustration

Follow identity §7 and the social pack rules (`brand/social-launch-pack/README.md`, `aussie-pharmacy-visual-bible.md`): real Australian pharmacy scenes with meaning; pharmacists in the white short-sleeved mandarin-collar tunic with name badge and dark trousers (never a long white coat); no big logo, website address or text burned into photos; persona portraits are illustrative, never testimonials or real users. Text over photos sits on a navy scrim (`rgba(2,31,76,.5)` or stronger).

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
3. Purple/magenta gradient bands, gradient buttons or gradient text (retired by decision 3).
4. Centred hero + three identical feature cards as a default layout.
5. Everything in shadowed rounded cards; cards inside cards.
6. Emoji as icons; mixed icon families (Lucide only).
7. Low-contrast grey-on-grey text, or text under 12 px.
8. Stock imagery that is not Australian pharmacy work, or that pretends to be the user's workplace; long white coats.
9. Placeholder copy, fake metrics, decorative "New!" or "AI" badges.
10. Glassmorphism, neumorphism, heavy blur or 3D in working screens.
11. Bounce, spring, overshoot, repeated pulsing or attention animations.
12. The logo in a white box on a dark surface, or any redrawn or recoloured logo.

## 9. Tokens (how this reaches code)

1. **Source:** [`design-tokens/`](../../design-tokens/README.md). `build-tokens.mjs` generates DTCG `chemisttasker.tokens.json`, `theme.css` and `contrast-report.md` from the decided values (logo-pixel brand colours, the Figma violet scale, identity §4.1 roles, §4.5 dark roles, §3 type, radius, shadow and §9 motion). The build fails on any contrast regression.
2. **Shared Core** `CHEMISTTASKER_BRAND` moves to the logo-pixel values (identity §21 names the five files and the test to change).
3. **Vite** maps the tokens onto its existing `--ct-*` variables in `sleekTheme.tsx`; **Next** imports `theme.css` (and `public/theme.ts`); **Expo** derives `constants/tokens.ts`.
4. A contract test compares the three clients' resolved values with the token source so drift fails CI.

**Known drift to correct** (audit of 6 December 2026 against the decided identity): code brand colours `#06214A / #5222B8 / #D600C8 / #00BDD2 / #008DDB` → logo-pixel values; violet primary buttons → navy; purple/magenta gradient banners (`BrandBanner`, the mobile band) → a Set A navy panel; ambient radial washes in `DashboardShell` and `DashboardTopShell` → flat page; raster and white-box logos → kit SVGs (reversed lockup on dark); web card radius 20 → 12; single violet focus ring → double ring; input borders → `#64748B`; unreadable light-mode avatar initials → white on navy; Expo non-brand persona palette → the canonical map; Outfit 700 added to the loaded font weights; Expo error and empty cards → the NA01 anatomy.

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

**Every screen change (must pass):** tokens only (no raw values), banned patterns absent, light and dark checked, 320 / 390 / 1440 widths (kiosk 1280), contrast and focus targets met, logo rules followed, identity §8 component specs matched.

**Once per screen family:** before/after captures (`frontend_web/e2e/visual-capture.spec.mjs`, opt-in via `CT_VISUAL_CAPTURE_DIR`), an independent agy review with four separate judgements (functional usability, visual sophistication, brand personality, emotional appeal), Vite/Next/Expo parity, and appearance baselines updated deliberately.
