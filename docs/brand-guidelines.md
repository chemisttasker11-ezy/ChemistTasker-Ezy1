# ChemistTasker Brand Guidelines v1.0

> Last updated: 2026-12-06
> Status: Draft for owner approval (PR #294)
> Source of truth for brand identity. Product application rules live in `docs/frontend/VISUAL_SYSTEM.md`; behaviour and copy rules in `docs/frontend/FRONTEND_GOLDEN_RULES.md`. Synced to `assets/design-tokens.json` / `.css` with the repo's Brand skill (`node .agents/skills/brand/scripts/sync-brand-to-tokens.cjs`).

## Quick Reference

| Element | Value |
|---------|-------|
| Primary Color | #5222B8 |
| Secondary Color | #06214A |
| Accent Color | #D600C8 |
| Primary Font | Inter (UI) with Outfit (display) |
| Voice | Calm, Helpful, Pharmacy-first |

---

## 1. Color Palette

### Primary Colors

| Name | Hex | RGB | Usage |
|------|-----|-----|-------|
| Violet | #5222B8 | rgb(82,34,184) | Primary actions, active controls |
| Violet Dark | #43199B | rgb(67,25,155) | Hover and pressed states |
| Violet Light | #F3EEFF | rgb(243,238,255) | Selected rows, soft fills |
| Violet Deep | #3C18A8 | rgb(60,24,168) | Links, active navigation, figures, focus ring |

### Secondary Colors

| Name | Hex | RGB | Usage |
|------|-----|-----|-------|
| Navy | #06214A | rgb(6,33,74) | Identity, primary text, brand panels |
| Navy Dark | #08111F | rgb(8,17,31) | Dark theme canvas |
| Navy Light | #E8EDF6 | rgb(232,237,246) | Navy soft fills |

### Accent Colors

| Name | Hex | RGB | Usage |
|------|-----|-----|-------|
| Magenta | #D600C8 | rgb(214,0,200) | Small accents only (text: #C000B4) |
| Magenta Light | #FDF0FC | rgb(253,240,252) | Magenta soft fills |
| Cyan | #00BDD2 | rgb(0,189,210) | Network and highlight accents, never body text |
| Blue | #008DDB | rgb(0,141,219) | Secondary accent (text: #0369A1) |

### Neutral Palette

| Name | Hex | RGB | Usage |
|------|-----|-----|-------|
| Mist | #F5F8FC | rgb(245,248,252) | Light page canvas (flat) |
| White | #FFFFFF | rgb(255,255,255) | Cards, inputs |
| Text Secondary | #59677E | rgb(89,103,126) | Supporting text |
| Text Muted | #63708C | rgb(99,112,140) | Non-essential meta text |
| Border | #E6EAF2 | rgb(230,234,242) | Dividers, card boundaries |
| Border Strong | #818EA6 | rgb(129,142,166) | Control boundaries (3:1) |

### Semantic Colors

| State | Hex | Usage |
|-------|-----|-------|
| Success | #17663A | Confirmed, paid, completed (on #E4F5EA) |
| Warning | #8A4B00 | Pending, attention, expiring (on #FDF0D9) |
| Error | #B42318 | Errors, destructive confirmation (on #FDE8E7) |
| Info | #0369A1 | Informational notices (on #E7F0FF) |

### Persona Accents (identity, never status)

| Persona | Hex |
|---------|-----|
| Owner / Admin | #06214A |
| Pharmacist | #5222B8 |
| Other staff | #D600C8 |
| Explorer | #00BDD2 |
| Organisation | #008DDB |

### Accessibility

- Navy text on white: 15.9:1 (AAA). Secondary text on white: 5.7:1 (AA).
- White on violet buttons: 9.2:1. Violet deep links/focus on white: 11.1:1.
- Control boundaries (Border Strong) 3.3:1 on white, 3.1:1 on mist.
- Magenta, cyan and blue accents are not text colours on white; use the listed text variants.
- All interactive elements meet WCAG 2.2 AA. Full table: `docs/frontend/VISUAL_SYSTEM.md` appendix.

---

## 2. Typography

### Font Stack

```css
--font-heading: 'Outfit', 'Inter', 'Segoe UI', Arial, sans-serif;
--font-body: 'Inter', 'Segoe UI', Arial, sans-serif;
```

Only Outfit 500/600 and Inter 400/500/600 load, self-hosted (no Google Fonts requests).

### Type Scale

| Element | Size (Desktop) | Size (Mobile) | Weight | Line Height |
|---------|----------------|---------------|--------|-------------|
| Display (marketing) | 56px | 40px | 600 | 1.08 |
| H1 | 30px | 26px | 600 | 1.2 |
| H2 | 22px | 22px | 600 | 1.27 |
| H3 | 18px | 18px | 500 | 1.33 |
| Body | 15px | 16px | 400 | 1.47 |
| Body Large | 16px | 16px | 400 | 1.5 |
| Small | 13px | 13px | 400 | 1.38 |
| Caption | 12px | 12px | 500 | 1.33 |
| Figure (KPI, money) | 28px | 28px | 600 | 1.14 |

Sentence case throughout. Tabular figures for money and times.

---

## 3. Logo Usage

### Variants

| Variant | File | Use Case |
|---------|------|----------|
| Stacked | chemisttasker-logo.svg | Auth, splash, marketing on light |
| Stacked on dark | chemisttasker-logo-on-dark.svg | Navy and dark surfaces |
| Horizontal | chemisttasker-logo-horizontal.svg | App shells and headers on light |
| Symbol | chemisttasker-symbol.svg | Collapsed sidebar, small spaces |
| Symbol on dark | chemisttasker-symbol-on-dark.svg | Small spaces on dark |
| Parts | part-bottle, part-rx, part-check, part-squares | Illustration vocabulary only |

Files: `frontend_web/public/assets/brand/` and `frontend_web/landing_next/public/assets/brand/`.

### Clear Space

Minimum clear space = height of the bottle's cap on every side.

### Minimum Size

| Context | Minimum Width |
|---------|---------------|
| Digital - Full Logo | 120px |
| Digital - Icon | 24px |
| Print - Full Logo | 35mm |
| Print - Icon | 10mm |

### Don'ts

- Don't redraw, rotate, skew, stretch or crop the logo
- Don't recolour it or use colours outside the approved palette
- Don't place it inside a white box on dark surfaces; use the on-dark variant
- Don't add shadows, glows or effects
- Don't place it on busy photography without a navy scrim

---

## 4. Voice & Tone

### Brand Personality

| Trait | Description |
|-------|-------------|
| **Calm** | Reassuring under pressure; pharmacies are busy places |
| **Helpful** | Shows the next step and helps the user take it |
| **Pharmacy-first** | Speaks the language of owners, pharmacists and staff |
| **Trustworthy** | Honest about status, money and commitments |

### Voice Chart

| Trait | We Are | We Are Not |
|-------|--------|------------|
| Calm | Steady, clear | Alarmist, shouty |
| Helpful | Guiding, practical | Lecturing, explaining the backend |
| Pharmacy-first | Familiar, professional | Techy, jargon-heavy |
| Trustworthy | Precise, transparent | Vague, overpromising |

### Tone by Context

| Context | Tone | Example |
|---------|------|---------|
| Marketing | Warm, benefit-focused | "Fill your next shift with people you trust." |
| Product guidance | Clear, short | "Choose the dates you can work." |
| Error messages | Calm, solution-focused | "We couldn't load your shifts. Try again." |
| Permission | Respectful, specific | "Only your pharmacy manager can approve this." |
| Success | Brief, factual | "Your application has been sent." |

### Prohibited Terms

| Avoid | Reason |
|-------|--------|
| Token, payload, record, endpoint, state transition | Developer language |
| Revolutionary, seamless, best-in-class | Empty claims |
| Successfully processed | Say what actually happened |
| Invalid | Say what to fix |
| AI-powered (unless a real AI feature exists) | Misleading |

---

## 5. Imagery Guidelines

### Photography Style

- **Subjects:** real pharmacies, dispensaries, counters and pharmacy teams at work
- **Lighting:** bright, natural, clean
- **Text over photos:** 40–60% navy scrim
- **Persona photos:** illustrative only, never testimonials or real users

### Illustrations

- Style: navy linework built from the logo parts (bottle, Rx, check, squares) and pharmacy objects (shelves, counter, dispensary)
- Colors: brand palette only, accents as small fills
- Line weight: 1.5–2px consistent stroke
- No generic orbs, rings, blobs, sparkles or glowing plus signs

### Icons

- Style: Lucide outline
- Stroke: 1.75px
- Sizes: 16 / 20 / 24
- Fill: none (outline only); no emoji

---

## 6. Design Components

### Buttons

| Type | Background | Text | Border Radius |
|------|------------|------|---------------|
| Primary | #5222B8 | #FFFFFF | 10px |
| Secondary | Transparent, 1px #818EA6 | #06214A | 10px |
| Tertiary | Transparent | #3C18A8 | 10px |
| Destructive (final confirm) | #B42318 | #FFFFFF | 10px |

### Cards

- Background #FFFFFF, 1px #E6EAF2 border, 16px radius (24px banners), no shadow at rest
- Padding 16 / 20 / 24 (mobile / tablet / desktop)

### Focus

- 2px solid #3C18A8, 2px offset, on every interactive element

Full component anatomy: `docs/frontend/VISUAL_SYSTEM.md` section 8.
