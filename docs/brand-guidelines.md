# ChemistTasker Brand Guidelines v2.0

> Last updated: 2026-12-06
> Status: Senior design decisions, 6 December 2026 (see `docs/frontend/VISUAL_SYSTEM.md` section 0.1). This file is the Brand-skill summary.
> Reference material (not decisions): `brand/` (identity v1/v2 proposals, logo kit, launch pack).
> Product application: [`docs/frontend/VISUAL_SYSTEM.md`](frontend/VISUAL_SYSTEM.md). Tokens: [`design-tokens/`](../design-tokens/README.md) (`node design-tokens/build-tokens.mjs`).

## Quick Reference

| Element | Value |
|---------|-------|
| Primary Color | #06214A |
| Secondary Color | #5222B8 |
| Accent Color | #D600C8 |
| Primary Font | Inter (text) with Outfit (display) |
| Voice | Direct, Practical, Warm, Professional, Even-handed |

---

## 1. Color Palette

Handbook-approved values (D1, UX & Frontend Handbook 2026). Navy is identity; violet is the action colour (D2). The logo artwork keeps its own pixel colours.

### Primary Colors

| Name | Hex | RGB | Usage |
|------|-----|-----|-------|
| Navy | #06214A | rgb(6,33,74) | Headings, logo, brand panels, app chrome, secondary-button outline |
| Navy Dark | #011633 | rgb(1,22,51) | Deepest navy ground |
| Navy Light | #EAF0F7 | rgb(234,240,247) | Selected option, active navigation ground |
| Navy Hover | #0B2A5B | rgb(11,42,91) | Navy surface hover |

### Secondary Colors

| Name | Hex | RGB | Usage |
|------|-----|-----|-------|
| Violet | #5222B8 | rgb(82,34,184) | Primary actions, selected controls, pharmacist accent, Rx R |
| Violet Dark | #43199B | rgb(67,25,155) | Primary button hover (#370187 pressed) |
| Violet Light | #F3EEFF | rgb(243,238,255) | Selected and soft violet fills |

### Accent Colors

| Name | Hex | RGB | Usage |
|------|-----|-----|-------|
| Magenta | #D600C8 | rgb(214,0,200) | Logo quadrant, other-staff accent (text: #C000B4) |
| Cyan | #00BDD2 | rgb(0,189,210) | Logo quadrant, explorer accent, fills only (text: #007A8A) |
| Blue | #008DDB | rgb(0,141,219) | Logo quadrant, organisation accent, fills only (text: #0369A1) |

### Neutral Palette

| Name | Hex | RGB | Usage |
|------|-----|-----|-------|
| Page | #F7F9FC | rgb(247,249,252) | App page background |
| Surface | #F6F8FA | rgb(246,248,250) | Section ground, hover ground |
| Card | #FFFFFF | rgb(255,255,255) | Cards and inputs |
| Ink | #16283F | rgb(22,40,63) | Body text |
| Muted | #475569 | rgb(71,85,105) | Secondary text |
| Faint | #64748B | rgb(100,116,139) | Tertiary text, input borders (3:1) |
| Border | #D9E2EC | rgb(217,226,236) | Decorative card and divider borders only |

### Semantic Colors

| State | Hex | Usage |
|-------|-----|-------|
| Success | #0F6B3A | Confirmed, completed (on #E6F4EA) |
| Warning | #8A6D00 | Pending, attention (on #FEF6D8) |
| Error | #B42318 | Errors, destructive (on #FDECEA) |
| Info | #0369A1 | Links, booked state, focus ring |

### Accessibility

- Navy on white 16.12:1; ink on white well above AA; muted #475569 7.58:1; faint #64748B 4.76:1.
- Links #0369A1 5.91:1 on white. Magenta #D600C8 is 4.47:1, so magenta text uses #C000B4 (5.38:1); cyan and blue are fills, with text variants #007486 and #0369A1.
- Focus: double ring, 2 px white inner + 3 px #0369A1 outer.
- Every required pair is recomputed in `design-tokens/contrast-report.md` (light and dark).

---

## 2. Typography

### Font Stack

```css
--font-heading: 'Outfit', 'Inter', 'Segoe UI', Arial, sans-serif;
--font-body: 'Inter', 'Segoe UI', Arial, sans-serif;
```

Self-hosted. Outfit 600 (700 for marketing display only), Inter 400/500/600.

### Type Scale

| Element | Size (Desktop) | Size (Mobile) | Weight | Line Height |
|---------|----------------|---------------|--------|-------------|
| Display XL | 56px | 40px | 700 | 60px |
| Headline LG | 32px | 28px | 600 | 40px |
| Headline MD | 28px | 24px | 600 | 36px |
| Headline SM | 24px | 22px | 600 | 32px |
| Title MD | 18px | 18px | 600 | 26px |
| Body LG | 18px | 16px | 400 | 28px |
| Body MD | 16px | 16px | 400 | 24px |
| Body SM | 14px | 14px | 400 | 20px |
| Label SM | 12px | 12px | 600 | 16px |

Display tracking −0.04em; headlines −0.02em. Tabular figures for dates, times and money.

---

## 3. Logo Usage

### Variants

| Variant | File | Use Case |
|---------|------|----------|
| Horizontal | chemisttasker-logo-horizontal.svg | Product headers on light |
| Horizontal on dark | chemisttasker-logo-horizontal-on-dark.svg | Product headers on navy or dark |
| Full logo with tagline | chemisttasker-logo.svg / chemisttasker-logo-on-dark.svg | Large and marketing use |
| Symbol | chemisttasker-symbol.svg / chemisttasker-symbol-on-dark.svg | Small spaces, avatars, loading, favicon |

Source: the real logo `frontend_web/public/assets/official-logo.png`, as vector SVGs in `frontend_web/public/assets/brand/` and `frontend_web/landing_next/public/assets/brand/` (logo-pixel colours). Do not use the `brand/logo-kit` SVG redraws; its exact-pixel PNG masters are fine for raster use.

### Clear Space

At least the height of the bottle cap on every side.

### Minimum Size

| Context | Minimum Width |
|---------|---------------|
| Digital - Full Logo | 120px |
| Digital - Icon | 24px |
| Print - Full Logo | 35mm |
| Print - Icon | 10mm |

### Don'ts

- Don't redraw, rotate, skew, stretch or crop the logo
- Don't recolour it; product UI uses the horizontal logo without the tagline
- Don't put it in a white box on dark surfaces; use the reversed lockup
- Don't add shadows, glows or effects
- Don't place it on busy photos without a navy scrim

---

## 4. Voice & Tone

### Brand Personality

| Trait | Description |
|-------|-------------|
| **Direct** | "Post a shift." / "Post your availability." |
| **Practical** | Dates, times, places and rates first |
| **Warm, not soft** | "Good teams stay in the loop." |
| **Professional** | AHPRA, roster, invoice, named properly |
| **Even-handed** | Owner and locum get equal weight |

### Voice Chart

| Trait | We Are | We Are Not |
|-------|--------|------------|
| Direct | Short, clear verbs | "Unlock the future of pharmacy staffing!" |
| Practical | Facts before adjectives | Vague promises about "connection" |
| Warm | Human, on the pharmacist's side | Cutesy, emoji-heavy |
| Professional | Correct pharmacy terms | Slang, memes |

### Tone by Context

| Context | Tone | Example |
|---------|------|---------|
| Marketing | Warm, factual | "Locum shifts. Pharmacy teams. Better together." |
| Owner product | The gap, then the cover | "See the gap. Keep the pharmacy moving." |
| Worker product | The shift, then the fit | "Keep your next shift within reach." |
| Error messages | Calm, solution-focused | "We couldn't load your shifts. Try again." |
| Pricing | Exact | "Only pay when a shift is successfully filled." |

### Prohibited Terms

| Avoid | Reason |
|-------|--------|
| Gig, side hustle, temp (for a person) | Pharmacy work is regulated professional work |
| Booked (for an application) | Overstates the status; use "applied" / "confirmed" |
| Licence (for Australian pharmacists) | Use "AHPRA registration" |
| "from $30" | The fee is exact |
| Australia's two-sided board (in customer posts) | Internal line only |

---

## 5. Imagery Guidelines

### Photography Style

- **Subjects:** real Australian pharmacy scenes with meaning
- **Uniform:** white short-sleeved mandarin-collar tunic, name badge, dark trousers; never a long white coat
- **No text, big logo or website address on photos**; the caption does the talking
- **Persona portraits:** illustrative, never testimonials

### Illustrations

- Navy grounds with the reversed symbol and simple white pharmacy linework, one quadrant colour per piece
- Brand palette only; no orbs, rings, blobs or gradients

### Icons

- Style: Lucide outline
- Stroke: 1.75px (2 active on mobile tabs)
- Sizes: 16 / 20 / 24
- Fill: none; no emoji

---

## 6. Design Components

### Buttons

| Type | Background | Text | Border Radius |
|------|------------|------|---------------|
| Primary | #5222B8 | #FFFFFF | 10px web / 12px mobile |
| Secondary | #FFFFFF, 1.5px #06214A | #06214A | 10px web / 12px mobile |
| Ghost | Transparent | #06214A | 10px web / 12px mobile |
| Danger | #B42318 | #FFFFFF | 10px web / 12px mobile |

Component anatomy: identity §8 as reference, with VISUAL_SYSTEM section 0.1 applied.
