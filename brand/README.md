> **Status (6 Dec 2026):** reference material shared by the owner, not accepted decisions. Its "DECIDED" labels and the Figma files (built on an older `main`) are inputs. The design decisions are in `docs/frontend/VISUAL_SYSTEM.md` section 0.1.

# ChemistTasker — Brand Assets

Brand assets for ChemistTasker, the Australian pharmacy workforce marketplace
(owners post shifts, workers post availability — at the same time).
Shared into the repo on branch `brand-assets-20261206` (6 December 2026).
Branch only — nothing here is merged, deployed, or published.

## What's in here

| Path | What it is |
|---|---|
| `brand-identity.pdf` | Brand identity document (v1, 1 Dec 2026) |
| `brand-identity.md` | Brand identity document, source text (v1) |
| `brand-identity-v2-draft.md` | Brand identity v2 — DRAFT, not final |
| `brand-tokens.css` | Brand tokens, CSS (v1) |
| `brand-tokens-v2-draft.css` | Brand tokens, CSS — v2 DRAFT, not final |
| `brand-v2-assets.md` | v2 asset notes |
| `logo-kit.pdf` | Logo kit document (1 Dec 2026) |
| `logo-kit/` | Official logo kit — exact logo, lockups, symbol, favicon/app, social/print sizes, contact sheet. See `logo-kit/README.md`. |
| `social-launch-pack/` | Social launch pack — launch copy (v1/v2/v3), bios, captions, hashtags, banners, profile images, launch posts (v1/v2/v3), content batch 1, visual bible, shoot plan, videos. See `social-launch-pack/README.md`. |

The v2 brand-identity and token files are drafts. The v1 files are the decided set
unless Eslam says otherwise.

## Brand colours

- Navy `#021F4C`
- Magenta `#CD06BA`
- Purple / Indigo `#421CAD`
- Teal `#01C2D9`
- Blue `#028DE0`

Note: the logo-kit README records that the logo pixels (`#021F4C` etc.) differ
slightly from the code tokens in `shared-core/src/constants/brandIdentity.ts`
(`#06214A` etc.). Settle that in one direction before shipping tokens — do not
ship both.

## Fonts

Inter + Outfit.

## Authoritative profile photo

The exact YouTube avatar is the authoritative profile photo — use it, not a
rebuild of the logo:

`social-launch-pack/profiles/youtube-profile-original.png` (900×900)

Eslam's preference, 2 December 2026: this version's size and colours are better
than the logo-kit rebuilds.

## Rules for customer-facing copy and images

- Customer copy talks to the person, not the product.
- Never use "Australia's two-sided board" in customer posts — that line is
  internal only.
- Post images are real scenes with meaning: no big logo, no website address,
  and no text on the image. The caption underneath does the talking.
- Australian pharmacists wear a white short-sleeved mandarin-collar tunic +
  name badge + dark trousers. Never a long white coat.
- Assistants wear black tops.
- Do NOT force brand colours into a scene just for the logo. A neutral, real,
  modern Australian pharmacy is good enough.
- Do not copy other creators' posts — find ChemistTasker's own ideas; take only
  the underlying idea or format, never the creator's joke or content.
- Nothing in this folder is published by being here. Every post still needs
  Eslam's approval of the exact caption + image before it goes out.

## ⚠️ DRAFT ONLY — `social-launch-pack/posts-v3/` — DO NOT PUBLISH AS-IS

`posts-v3/` contains REAL photos of REAL, identifiable people from other
Australian pharmacies' own websites (e.g. Moss Vale Community Pharmacy) and
from Australian Pharmacist magazine. **No licence or permission was obtained
to use them as ChemistTasker marketing.** Publishing them as-is without
permission from the pharmacy/person — or Eslam explicitly accepting the risk —
is a legal and reputational risk. See the full warning at the top of
`social-launch-pack/posts-v3/README.md`. The original source files
(`posts-v3/sources/`) were deliberately NOT included in this branch.

## Excluded from this branch (deliberately)

- `logo-kit/_build/` — build scripts (Python) used to generate the kit PDFs;
  intermediates, not deliverables.
- `social-launch-pack/posts-v3/sources/` — original downloads of the v3 photos;
  they duplicate the built images in `posts-v3/` and are unlicensed originals.
- `social-launch-pack/videos/*.json` — media-generation tool metadata files
  (contain expiring CDN URLs); the two `.mp4` videos themselves are included.
- Brand-identity skill folders under `~/workspace/custom-skills/` — tools, not
  ChemistTasker assets.
- `ts-spaces/` / `space-versions/` / `space_data/` build folders — not assets.

No file in this branch contains a password, secret, API key, personal phone
number or home address. Checked before committing (6 Dec 2026). The only
email present is the public business address info@chemisttasker.com.au.
