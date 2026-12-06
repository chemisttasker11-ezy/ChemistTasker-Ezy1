# Photo-swap assets fix — ChemistTasker Figma mirror, branch tip 8f25af2c

- **Branch tip:** `8f25af2c1da8235ac077b53dbc6b11c5419272f6`, branch `phase3/acceptance-20261202`, repo `chemisttasker11-ezy/ChemistTasker-Ezy1`, PR #283.
- **Files:** Public `vEWO5rnUbT3nrjBQsH99TY`, page `16:2` (01 — Public screens); Dashboard + Mobile `v27mvg0NQIkUEWwxCAz7jG`, Mobile page `26:2138`.
- **Date:** 2026-12-02. Fixer: assets fixer (Front Package Step 2 follow-up to `review-assets.md`).
- **Read-only in the repo:** no code changes. No KEEP rows, sample names, tokens/variables, contradictions or P10 touched. `state-wave3.json` / `locked-head.json` untouched. No web screen W1–W62 and no mobile screen other than M1 touched.

## Outcome summary

- **All 8 expected assets VERIFIED at tip 8f25af2c** — fetched via GitHub `get_file_contents` at the full SHA, decoded, **viewed**, and matched to their git blob SHAs (§1). Nothing was left unverified.
- **All 10 swaps DONE: 5 USE + 5 CREATE.** Every upload returned HTTP 200 `success:true` with an image hash placed on the intended node, and a read-back probe confirmed all 10 panels now carry `IMAGE` fills with those exact hashes and their caption children intact (§2).
- **Screenshots:** Figma MCP rate limit hit on the `get_screenshot` calls (Education-plan daily limit, shared across agents). Per the task rule: paused 30 minutes and retried ONCE — 1 of 8 obtained (`p01-hero.png`, viewed, renders correctly with one caption-contrast finding); the retry's second call hung on a 120 s CLI timeout and the script aborted, so 7 screenshots are still owed (§2.4).

## 1. Per-asset verification (all at 8f25af2c, all VIEWED)

Base dir for the verified files: `full-pass/asset-verify/`. Git blob SHA = the SHA returned by `get_file_contents`; every file was re-hashed locally (`sha1("blob <len>\\0" + bytes)`) and matched. The two PNGs over the MCP display size were fetched via the raw download URLs the GitHub tool itself returned, and their sizes + blob SHAs matched exactly (team 2,199,716 bytes; hero 2,042,537 bytes).

| # | Repo path (at 8f25af2c) | Git blob SHA | Size / dims | What it actually shows (viewed) | Viewed |
|---|---|---|---|---|---|
| A1 | `frontend_web/landing_next/public/assets/pharmacist-priya.jpg` | `e5dd56ae…` | 277,725 B, 1024×1024 JPEG | Woman with long dark hair in a white pharmacy coat, smiling, in a bright community pharmacy with shelves of medicine packs behind her; potted plant + "CARE / OUR / HEALTH" wall text at left. Matches alt "Pharmacy professional in a bright community pharmacy". | Y |
| A2 | `frontend_web/landing_next/public/assets/pharmacist-mina.jpg` | `9bc81ca4…` | 302,063 B, 1024×1024 JPEG | Man with short dark hair/beard in a white coat, smiling in a bright pharmacy; coat bears a "Care Pharmacy" logo and a name badge reading "Mina Joseph — Pharmacist". Matches alt. | Y |
| A3 | `frontend_web/landing_next/public/assets/pharmacist-rahul.jpg` | `1531bc35…` | 330,198 B, 1024×1024 JPEG | Man with dark hair/moustache in a grey "Wellness Pharmacy" shirt, smiling in a bright pharmacy with shelves behind him. Matches alt. | Y |
| A4 | `frontend_web/landing_next/public/assets/pharmacist-david.jpg` | `d681e91c…` | 253,834 B, 1024×1024 JPEG | Man with dark hair in a white coat, smiling in a bright pharmacy with shelves behind him. Matches alt "Pharmacist in a community pharmacy". | Y |
| A5 | `frontend_web/landing_next/public/assets/personas/pharmacy-team.png` | `5eeee308…` | 2,199,716 B, 1672×941 PNG (RGBA) | Group photo of 8 pharmacy staff (mixed roles/uniforms incl. patterned polos, white coats, navy tunic, hijab) smiling at camera, **cut out on a transparent background**. Matches alt "A pharmacy team together in their workplace". | Y |
| A6 | `frontend_web/landing_next/public/assets/marketplace/marketplace-hero.png` | `7fb98a1e…` | 2,042,537 B, 1536×1024 PNG | Flat-lay on a pharmacy workroom table: folded white coat, thick reference book, calculator, navy work tote, lanyard + blank ID badge, notebooks and pens; shelves + plants behind. Matches the alt text word for word. | Y |
| A7 | `frontend_web/landing_next/public/assets/marketplace/pharmacy-workwear-reference.jpg` | `0dd6f219…` | 115,769 B, 1024×1536 JPEG (portrait) | Woman full-body on white background wearing a purple pharmacist tunic with white piping, "PHARMACIST" badge, black trousers and black flats. Matches caption "pharmacist wearing pharmacy workwear". | Y |
| A8 | `frontend_mobile/assets/images/landing/pharmacist-priya.jpg` | `8dbedf05…` | 65,920 B, 900×900 JPEG | Same woman/subject as A1 (same shoot, tighter crop, lower resolution) in the white coat in the bright pharmacy. **Different file from A1** (different SHA, size and crop) — the mobile copy was used for M1 as specified, not the web copy. | Y |

Full SHAs: A1 `e5dd56aeb9348159ddc77d2906ef4e7cd507fc97`, A2 `9bc81ca48a603e8d322a2f7188412e1372da6083`, A3 `1531bc3513ea29251f5718e16cf0925d614669be`, A4 `d681e91c59bb8488a167813a816ad961ad4571b9`, A5 `5eeee3082dcbb8ce8c2af092c63d9d9236aede61`, A6 `7fb98a1eac779b3c81bd0ce1cb209ca6016253ac`, A7 `0dd6f21900a578da7680923d4f7badd7816646e9`, A8 `8dbedf050f3db97b226ae86c6b2faeb5ee5958d1`.

### Framing crops (derived from the verified assets — no content altered, framing only)

The panels are 4:3 / 3:2 / 16:11 while the portraits are square, so each upload was pre-cropped to its panel's aspect ratio to keep heads intact (a centred FILL crop would have cut the tops of heads). Crops live in `full-pass/asset-verify/`:

| Upload file | Source | Crop | Panel aspect |
|---|---|---|---|
| `priya-4x3.jpg` (1024×768) | A1 | top-anchored, y 0–768 | 4:3 |
| `mina-4x3.jpg` (1024×768) | A2 | top-anchored, y 0–768 | 4:3 |
| `rahul-4x3.jpg` (1024×768) | A3 | top-anchored, y 0–768 | 4:3 |
| `david-4x3.jpg` (1024×768) | A4 | top-anchored, y 0–768 | 4:3 |
| `hero-4x3.png` (1365×1024) | A6 | centre, x 85–1450 | 4:3 |
| `workwear-3x2.jpg` (1024×683) | A7 | top-anchored, y 0–683 | 3:2 |
| `priya-mobile-16x11.jpg` (900×619) | A8 | top-anchored, y 0–619 | 16:11 |
| `team.png` (as-is) | A5 | none (panel sized 880×495 ≈ 16:9 to match) | 16:9 |

## 2. Per-swap results

Panel node IDs were confirmed live in Figma before editing (probe scripts `fix-assets-probe-pub.js`, `fix-assets-probe-pub2.js`, `fix-assets-probe-m1.js`). Uploads used the Figma MCP `upload_assets` tool with `nodeIds` (FILL); each POST returned `success:true`, HTTP 200, an image hash and the matching `placedOnNodeId`. A read-back probe (`fix-assets-verify-pub.js`, `fix-assets-verify-m1.js`) then confirmed every panel's `fills[0].type === "IMAGE"`, `scaleMode === "FILL"`, and the exact hash from its upload, with all caption/text children still present. Scripts: `fix-assets-create-pub.js`, `fix-assets-create-m1.js`.

### 2.1 USE — tint panel → verified photo (5)

| # | Screen | Panel (node) | Before | After (asset → imageHash) |
|---|---|---|---|---|
| U1 | P01 Home, Hero | `hero-visual` `16:39`, 560×420 | SOLID tint, bound var `3:32` (rgb 0.89,0.87,0.96), 2 caption texts | A1 priya-4x3.jpg → `34008438a4cff68f1b69fc5f2b4e2b373b1a9c2a`. Captions kept: "Photo: pharmacy professional in a bright community pharmacy" + "People at the heart of pharmacy." |
| U2 | P02 Shifts board, Hero | `hero-visual` `21:45`, 560×420 | SOLID tint `3:32`, caption texts + skill badges | A3 rahul-4x3.jpg → `93ad26c525a2881facf651976d0c0210c64fd2b6`. Captions + VACCINATION / COMPOUNDING / FRED badges kept. |
| U3 | P03 Talent board, Hero | `hero-visual` `22:62`, 560×420 | SOLID tint `3:32`, caption texts | A2 mina-4x3.jpg → `fd7d9b3a511238d92c09931ecdf09e07f8c90d7d`. Captions kept: "Photo: pharmacist…" + "Skills that make a difference." + "Find your people. Find your fit." |
| U4 | P08 Marketplace, Hero | `hero-visual` `32:400`, 560×420 | SOLID tint `3:32`, caption texts | A6 hero-4x3.png → `10773d317d1d67cfe895d376726a3179b30c7c91`. Captions kept: "Photo: white pharmacy coat…" + "Sell. Swap. Free." + "Give useful items another working life." |
| U5 | P08 Marketplace, Trust | `trust-photo` `32:451`, 480×320 | SOLID tint `3:32`, 1 caption text | A7 workwear-3x2.jpg → `5bef2d14871f59bfabe79a46d3075f91b0785072`. Caption kept: "Photo: pharmacist wearing pharmacy workwear". |

### 2.2 CREATE — panel drawn, then verified photo applied (5)

Code layouts confirmed at tip 8f25af2c from `frontend_web/landing_next/app/landing-page.tsx` (hero `photo-main` + `photo-small` both inside `hero-visual`; `pharmacy-team-portrait` first in the Workspaces section; `community-photos` with mina + rahul + pill; `frontend_mobile/app/welcome.tsx` hero photo `width 100%, aspectRatio 16/11`, caption "People at the heart of pharmacy.").

| # | Screen | Panel created (node) | Placement (from code) | After (asset → imageHash) |
|---|---|---|---|---|
| C1 | P01 Home, Hero | `photo-small` `106:659`, 264×198, radius 20, 4px white stroke | Absolute child of Hero frame `16:17` at Hero-local (760,310) — overlaps the bottom-left corner of `hero-visual`, extending 24px below/left, matching `photo-small` inside `hero-visual` in code. (Exact CSS offsets were not in the repo records; overlap amount is the fixer's judgement — see §3.) | A4 david-4x3.jpg → `d2a0de766b0f80a404ae9fda14f2221711c3f61c` |
| C2 | P01 Home, Workspaces | `pharmacy-team-photo` `106:660`, 880×495, radius 20, centred | First child of Workspaces `16:84` (above the "See what ChemistTasker adds…" heading), per `pharmacy-team-portrait` preceding the heading in code. Transparent PNG shows the section background through — as in code (page background). | A5 team.png → `a6752091b3d8d98981907ba24d770687289b1e35` |
| C3 | P01 Home, Community | `community-photo-mina` `106:662`, 660×486, radius 20 | First child of Community `16:166`, inside new row frame `community-photos` `106:661` (1344×486, gap 24), above the copy — photos precede copy in code's `community-grid`. | A2 mina-4x3.jpg → `fd7d9b3a511238d92c09931ecdf09e07f8c90d7d` (same image as U3) |
| C4 | P01 Home, Community | `community-photo-rahul` `106:663`, 660×486, radius 20 | Same row as C3, second panel. | A3 rahul-4x3.jpg → `93ad26c525a2881facf651976d0c0210c64fd2b6` (same image as U2) |
| C5 | M1 Welcome | `welcome-hero-photo` `145:1764`, 358×246, radius 20 | Inserted into content frame `26:2145` at index 3 — after eyebrow/headline/lede, before the two buttons — per `welcome.tsx` (photo inside the BrandBand column after the pitch). Caption pill `145:1765` added bottom-left (navy #021F4C pill, teal dot, white Inter 13 text "People at the heart of pharmacy."), per code `captionRow`/`caption`. Dashboard-file variables were not rebound; the pill uses literal token colours. | A8 priya-mobile-16x11.jpg → `03953ef74cd7cdb0a384814c380c6b7ef9b70314` |

### 2.3 P01 as a whole

P01 takes 5 of the 10 changes (U1 + C1–C4) and was re-checked as a whole: hero-visual now a photo with both captions intact, photo-small overlapping its bottom-left, team photo centred at the top of Workspaces, two community photos in a row above the Community copy. No other P01 node was edited.

### 2.4 Screenshots — Figma MCP rate limit (retry result)

- First attempt (8 `get_screenshot` calls: P01 Hero, P01 Workspaces, P01 Community, P02 hero, P03 hero, P08 hero, P08 trust, M1): **all failed** — "You've reached the Figma MCP tool call limit on the Education plan" (200 calls/day, shared across agents). No screenshot was obtained; nothing was re-attempted in the same window (no hammering).
- Per the task rule the fixer paused 30 minutes and retried ONCE via `fix-assets-shots-retry.py`: **partial success — 1 of 8 obtained.** `p01-hero.png` (413,680 B) downloaded and viewed. The second call (`p01-workspaces`) hung: the Figma CLI call timed out after 120 s (the call appeared to stall on an approval wait), the retry script aborted with `TimeoutExpired`, and the remaining 6 screenshots were never attempted. No further retries were made (one retry only, per the task rule — do not hammer).
- Screenshots obtained (1): `full-pass/asset-shots/p01-hero.png` — **viewed**. The P01 hero renders correctly: Priya photo fills `hero-visual`, David `photo-small` overlaps its bottom-left corner with a white border, all copy/buttons/chips intact.
- **Visual finding from the P01 hero shot:** the two caption texts sit on top of the photo (kept as built, per the assets report), and the bold line "People at the heart of pharmacy." runs across the subject's dark hair — its right end ("pharmacy.") loses contrast against the hair. The smaller grey line above it stays readable. Left as built; a follow-up could put the caption on a white pill/scrim or move it to the bottom over the white coat, but that is a design decision, not part of this swap.
- Screenshots **not obtained** (7): `p01-workspaces.png`, `p01-community.png`, `p02-hero.png`, `p03-hero.png`, `p08-hero.png`, `p08-trust.png`, `m1-welcome.png`. A fresh screenshot pass (after the quota resets / approval wait clears) is still owed for: team-photo and community-row rendering, P02/P03/P08 hero photos, P08 trust photo, and the M1 caption pill (240px wide — borderline for the 31-char caption, clipping not yet checked visually).

**What is verified without the screenshots:** all 10 panels carry the correct IMAGE fills (hashes match the uploads exactly) and all caption children are present — confirmed by the read-back probes. The P01 hero was also verified visually (see §2.4). What screenshots still owe: a visual check that the other 9 photos render (not blank), caption legibility over the P02/P03/P08 photos, and the M1 caption pill (clipping not yet checked).

## 3. Open items / notes for the parent

1. **Screenshots pending (rate limit + one hung call)** — see §2.4. Only `p01-hero.png` was obtained and viewed. The other 7 need a fresh screenshot pass once the quota/approval wait clears; the structural verification (fills + hashes + captions) is complete for all 10.
2. **No tint panel left in place.** All 10 USE/CREATE panels are photos. No asset was left unverified; no fake photo was used. KEEP rows untouched.
3. **Photo-small overlap is a judgement call.** The repo records give `photo-small`'s DOM position (inside `hero-visual`) but not its CSS offsets; the panel was placed overlapping the hero-visual's bottom-left corner, 24px out on the left and bottom. Worth a glance at the P01 hero screenshot when available.
4. **Caption text sits on top of the photos** (kept per the assets report: captions are the code's own alt/copy). Dark navy text on the bright photos should read, but the screenshot check should confirm legibility — especially P02's skill-badge chips and P08 trust-photo's caption.
5. **Pre-existing page overlap (not caused by this fix, not fixed):** on the Public page, P01 (`16:3`, y 0, h 5396) already overlapped P02 (`21:26`, y 4460) by ~936px before this work. Adding the team photo (+519px) and community row (+502px) grows P01 further, so the overlap is now larger. No other screen was moved (out of scope); a page-tidying pass could re-space the screens with `nextScreenY`, but that was not this task.
6. **Mina photo carries a visible name badge** ("Mina Joseph — Pharmacist", plus a "Care Pharmacy" logo) — that is in the real repo asset, not something added. The P03 sample-names flag (Sara Ahmed / Mina / Rahul / Priya are sample data) still stands: the hero/community photos are illustrative brand photography and were **not** attached to the P03 talent cards.
7. **M1 caption pill** uses literal token colours (#021F4C navy, #01C2D9 teal dot) rather than a Dashboard-file variable bind, to avoid binding a wrong `2:x` variable. If the Dashboard file has a proper navy variable, a follow-up may rebind it by name.
8. **Figma quota:** this task used ~13 Figma MCP calls (3 probes, 2 creates + 1 retry, 2 verifies, 8 screenshots attempted). The daily 200-call shared limit was hit during screenshots.

## Evidence index

- Asset files + GitHub responses: `full-pass/asset-verify/` (`*.json` tool outputs, decoded `*.jpg`/`*.png`, `*-4x3`/`*-3x2`/`*-16x11` crops, `welcome.tsx`, `landing-page.tsx` at 8f25af2c).
- Scripts: `full-pass/fix-assets-probe-pub.js`, `fix-assets-probe-pub2.js`, `fix-assets-probe-m1.js`, `fix-assets-create-pub.js`, `fix-assets-create-m1.js`, `fix-assets-verify-pub.js`, `fix-assets-verify-m1.js`, `fix-assets-shots-retry.py`, `upload-pub.json`, `upload-m1.json`.
- Sources: `full-pass/review-assets.md` (USE/CREATE/KEEP table), `full-pass/delta-8f25af2c.md` (tip), `_build/w3-p01-home.js`, `w3-p02-shifts.js`, `w3-p03-talent.js`, `w3-p08-marketplace.js`, `w3-m01-m08.js`.
