# ChemistTasker — Logo Kit

Base: the exact logo from `chemisttasker11-ezy/ChemistTasker-Ezy1`, main `1f00f6b4`,
`frontend_web/public/assets/official-logo.png` (1491 × 1055, SHA `10ee5f5a…`).
Tagline **"PHARMACY WORKFORCE PLATFORM" removed** — nothing else redrawn.
Bottle, "Chemist / TaskeRx" wordmark and the Rx (purple R, blue x dropping
below the baseline) are the original pixels. PNG masters are exact-pixel
crops; SVGs are a clean vector redraw of the same mark (same colours,
same proportions) for scaling — use the PNG when exactness matters most.

Colours (sampled from the logo pixels):
- Navy `#021F4C` — bottle, cap, wordmark
- Magenta `#CD06BA` — top-left quadrant
- Purple `#421CAD` — top-right quadrant, Rx R
- Teal `#01C2D9` — bottom-left quadrant
- Blue `#028DE0` — bottom-right quadrant, Rx x
- Tick: white. Reversed Rx: light violet `#B79CFF` R, light blue `#7DD3FC` x.

## What is in here

| Folder | What | Use it for |
|---|---|---|
| `01-lockup-primary/` | Full lockup: bottle + Chemist / TaskeRx | Headers, website, decks, print, email |
| `02-symbol/` | Bottle only | Mobile nav, avatars, app loading, small spaces |
| `03-favicon-app/` | Favicon, app icon, splash | Browser tab, iOS/Android, PWA |
| `04-social-print/` | Profile squares, OG 1200×630 | Facebook / Instagram / LinkedIn, link previews |
| `contact-sheet.png` | All main variants on one page | Quick visual check |

## Variants — which one, where

- **Colour, transparent** (`*-transparent-*.png` / `*.svg`) — default. On white
  or very light backgrounds only.
- **Colour, on white** (`*-on-white-*.png`) — use when the background is
  unknown (Word, email, PDFs). No transparency surprises.
- **Reversed, transparent** (`*-reversed-transparent-*.png` / `*.svg`) —
  white bottle outline + white wordmark, quadrants kept. On navy `#021F4C`
  or dark backgrounds only. Never on white.
- **Reversed, on navy** (`*-on-navy-*.png`) — same, with the navy baked in.
- **One-colour navy** (`*-one-colour-navy-*`) — single-colour printing,
  fax, embroidery, stamps, watermarks. Tick is a knockout (transparent).
- **One-colour white** (`*-one-colour-white-*`) — same, for dark backgrounds.
  Tick is a knockout — it shows the background through it.
- **Simplified** (`*-simplified-*.png` / `favicon.svg`) — navy bottle + white
  tick only, quadrants dropped. Favicon and anything under 32 px.

## Sizes — minimums and picks

- **Lockup:** minimum 120 px wide. Below that, use the symbol only.
  Pick: web header `400` or `600`, retina / print `1200` or `2400`.
  Print master is `chemisttasker-lockup-transparent-2400.png` (2400 × 1004).
- **Symbol:** minimum 32 px. Pick: mobile nav `48`–`64`, in-app `128`–`256`,
  large / print `512`–`1024`. Symbol master is 346 × 467 px (tall, not square).
- **Favicon:** use `favicon.ico` (16/32/48, simplified) + `favicon.svg`.
  Do **not** use the colour 16 px — at 16 px the quadrants clog.
  `favicon-colour-*.png` is supplied only for 32 px+ tabs that can show it.
- **App icon:** `app-icon-1024-navy.png` (1024 × 1024, reversed symbol on navy).
  iOS: `apple-touch-icon-180.png`. Android: `android-chrome-192.png` /
  `android-chrome-512.png`, maskable `app-icon-maskable-512.png`.
  Splash: `splash-1242x2688-navy.png`.
- **Social:** profile `profile-square-1024-navy.png` (square, navy).
  Link preview `og-1200x630-white.png` / `og-1200x630-navy.png`.

## Rules

- Clear space: one cap height on all sides. Do not crowd the logo.
- Do not stretch, recolour the quadrants, add a shadow, or straighten the Rx x.
- Do not put the colour lockup on a busy photo without a white or navy tile.
- Blue `#028DE0` and teal `#01C2D9` are fills only — never body text
  (3.57:1 and 2.16:1 on white, they fail 4.5:1).
- The navy-tick calculator variant is retired. The ChatGPT favicon in the
  Vite app is retired — replace it with `favicon.ico` / `favicon.svg`.
- Token note (from the brand identity): the logo pixels (`#021F4C` etc.)
  differ slightly from the code tokens in
  `shared-core/src/constants/brandIdentity.ts` (`#06214A` etc.).
  Settle that in one direction before shipping tokens — do not ship both.

## Files at a glance

- Lockup PNGs: transparent / reversed / one-colour navy / one-colour white
  at 2400, 1200, 800, 600, 400, 240, 120 px wide; on-white and on-navy at
  2400 and 1200; SVGs for transparent, reversed, one-colour navy/white.
- Symbol PNGs: transparent / reversed / one-colour navy / one-colour white /
  simplified at 1024, 512, 256, 192, 128, 96, 64, 48, 32 px; on-navy and
  on-white squares at 1024 and 512; SVGs for the same five variants.
- Favicon/app: `favicon.ico`, `favicon.svg`, simplified + colour 48/32/16,
  Apple 180, Android 192/512, app icons 1024 (navy + white), maskable 512,
  splash 1242×2688.
- Social/print: profile squares 1024 (navy + white), OG 1200×630 (white + navy).

Built 1 Dec 2026. Nothing in the GitHub repo was changed — this kit is
files only, ready to drop into `frontend_web`, `frontend_mobile` and the
social accounts when Eslam approves.

## Cleanliness note (1 Dec 2026, v2)
The first transparent export left a white halo and speckles on dark
backgrounds. The v2 transparent files were decontaminated: outer edge
pixels are snapped to their true palette colour with the blend carried
in the alpha channel, interior edges (tick vs quadrants) kept smooth.
Check `contact-sheet.png`: colour transparent is clean on white, and
the reversed version is the one to use on black/navy — the colour
wordmark is navy and will disappear on a dark background by design.

## Cleanliness note, v3 (1 Dec 2026)
Checked again from the phone screenshot: the letter counters in "e"
and "a" were solid white, not transparent. On white that is invisible,
on black they showed as white blobs inside the navy letters. Fixed:
counters are now transparent (tick stays solid white). Verified at
zoom on black and on white — counters show the background through,
letters intact.
