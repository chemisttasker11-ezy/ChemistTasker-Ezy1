# Assets Manager review — ChemistTasker Figma mirror, branch tip 567ff208

- **Scope:** Public file `vEWO5rnUbT3nrjBQsH99TY` (P01–P49) + Dashboard + Mobile file `v27mvg0NQIkUEWwxCAz7jG` (W1–W62, M1–M115; M112–M115 added in the full pass, see NOTES §5).
- **Branch tip:** `567ff2081726161590b4cc8e980d64bd5a6a3992`, branch `phase3/acceptance-20261202`, repo `chemisttasker11-ezy/ChemistTasker-Ezy1`, PR #283.
- **Role:** review and decide only. Read-only in Figma; no edits made; no uploads. A follow-up fixer applies the swaps.
- **Date:** 2026-12-02. Reviewer: assets manager (Front Package Step 2).

## 0. Verification status — READ THIS FIRST

**Every real repo asset in this review is UNVERIFIED at tip 567ff208. Nothing was swapped, and no USE decision below is cleared to execute yet.**

What happened, in order:

1. **GitHub `get_file_contents` at ref `567ff208` (short):** failed — `could not resolve ref "567ff208" as a branch or a tag`.
2. **Same call at full SHA `567ff2081726161590b4cc8e980d64bd5a6a3992`:** failed — `MCP request failed with HTTP 429: too many requests`. Per the hard-stop rule for 429s, **no further GitHub calls were made** — no retries, no alternate endpoint, no delegation. (Note: the delta doc `full-pass/delta-567ff208.md` records successful GitHub reads at this same full SHA earlier in the day, so the 429 is a rate limit at the time of this review, not evidence the ref or files do not exist.)
3. **The local clone `~/workspace/chemisttasker-figma-build/repo` was NOT used** — the task forbids it (older #281 head, under an execution-risk notice). Files seen in a directory listing there were not opened, not viewed, and are not cited as evidence anywhere in this report.
4. **Figma live metadata was only partly reachable.** First `get_metadata` call hit the Education-plan MCP rate limit. One retry (as instructed) succeeded and returned the Public file's top-level pages (`0:1 Assets — Logo`, `3:136 00 — Foundations`, `9:2 06 — Components`, `16:2 01 — Public screens`). The next call (`get_metadata` on page `16:2`) hit the rate limit again. No further Figma calls were made — no hammering. The Dashboard + Mobile file's live metadata was **not** read at all in this review.

**Consequence:** the inventory below is built from the recorded build evidence in the workspace — `manifest-public.md`, `manifest-dashboard-mobile.md`, `state-wave3.json` (screen records + builder notes), the Wave-3 build scripts under `_build/` (which name every tint panel and caption verbatim), `full-pass/delta-567ff208.md` (§3.6, P14) and `full-pass/tip-update-p14-m47.md`. Those sources agree with each other on every panel listed. Figma-live confirmation of each panel (node IDs, exact panel bounds) and GitHub-tip confirmation of each asset file are both **still owed before any fixer swaps a photo in**.

**What the fixer must do before swapping:** (a) re-run `get_file_contents` at full SHA `567ff2081726161590b4cc8e980d64bd5a6a3992` for each asset path in §2, decode the base64 and **view** each image; (b) confirm the Figma panel node IDs live (Figma rate limit permitting); (c) only then replace the tint panel with the viewed asset. If any asset 404s or cannot be viewed at the tip, it stays UNVERIFIED and its panel stays tinted.

**Expected asset paths** (cited from the manifests + code-search fragments recorded in the workspace — these are the paths to check at the tip, not verified facts at the tip):

| Asset (URL as used in code) | Expected repo path to verify at 567ff208 |
|---|---|
| `/assets/pharmacist-priya.jpg` | `frontend_web/landing_next/public/assets/pharmacist-priya.jpg` |
| `/assets/pharmacist-mina.jpg` | `frontend_web/landing_next/public/assets/pharmacist-mina.jpg` |
| `/assets/pharmacist-rahul.jpg` | `frontend_web/landing_next/public/assets/pharmacist-rahul.jpg` |
| `/assets/pharmacist-david.jpg` | `frontend_web/landing_next/public/assets/pharmacist-david.jpg` |
| `/assets/personas/pharmacy-team.png` | `frontend_web/landing_next/public/assets/personas/pharmacy-team.png` |
| `/assets/marketplace/marketplace-hero.png` | `frontend_web/landing_next/public/assets/marketplace/marketplace-hero.png` |
| `/assets/marketplace/pharmacy-workwear-reference.jpg` | `frontend_web/landing_next/public/assets/marketplace/pharmacy-workwear-reference.jpg` |
| mobile `require('../assets/images/landing/pharmacist-priya.jpg')` in `frontend_mobile/app/welcome.tsx` | `frontend_mobile/assets/images/landing/pharmacist-priya.jpg` (separate mobile copy) |

Open question for the fixer (do not guess): the web code serves `/assets/…` URLs from the Next public dir (`frontend_web/landing_next/public/` per the manifest). Whether a second copy of the pharmacist photos also exists under `frontend_web/public/assets/` (the Vite public dir) must be confirmed at the tip; if both exist, the Next copy is the serving one for the public site.

**Brand guard:** no brand value changes in this review. Fonts Inter + Outfit; tokens `#021F4C / #421CAD / #CD06BA / #01C2D9 / #028DE0`; Set A navy. Photo swaps do not touch tokens, variables, or the 47-component library.

## 1. Decision counts

| Decision | Count | Meaning |
|---|---|---|
| **USE** (panel exists in Figma; swap in the named asset once verified) | 5 | P01 hero, P02 hero, P03 hero, P08 hero, P08 trust photo |
| **CREATE** (no panel exists in Figma; fixer draws the panel first, then swaps in the named asset once verified) | 5 | P01 hero small photo, P01 Workspaces team photo, P01 Community photos ×2, M1 welcome hero |
| **KEEP** (tint panel / placeholder stays; reason given per row) | 13 | Dynamic/user/API-driven images, initials avatars by design, non-photo brand panels, QR/state placeholders |
| **Total image usages inventoried** | **23** | §3 (all rows) + §4 (no-photo screens, for completeness) |

No photo was faked, invented, or uploaded in this review. No CREATE decision invents a person or a scene: every CREATE panel maps to a photo the code already renders (or, for P01 Community, photos the manifest records the code rendering).

## 2. Per-section decisions

Tint fill in the Figma build is `VariableID:3:32` (Public file) unless noted. Captions are quoted from the build scripts / manifests.

### 2.1 USE — panel exists, swap once the asset is verified at the tip

| # | Screen / section | Figma panel (from build script) | Asset to use | Code evidence (recorded) |
|---|---|---|---|---|
| U1 | **P01 — Home, Hero** (`hero-visual`, 560×420) | Single tint panel, caption "Photo: pharmacy professional in a bright community pharmacy" + "People at the heart of pharmacy." (`_build/w3-p01-home.js` L22–24) | `frontend_web/landing_next/public/assets/pharmacist-priya.jpg` | `landing-page.tsx`: `photo-main` — `<Image src="/assets/pharmacist-priya.jpg" alt="Pharmacy professional in a bright community pharmacy" …/>` |
| U2 | **P02 — Shifts board, Hero** (`hero-visual`, 560×420) | Tint panel, caption "Photo: pharmacist in a bright community pharmacy" + "Your next chapter starts here." / "Find your people. Find your fit." + skill badges VACCINATION / COMPOUNDING / FRED (`w3-p02-shifts.js` L19–23) | `frontend_web/landing_next/public/assets/pharmacist-rahul.jpg` | `PublicJobBoardPage.tsx` / `hero.tsx`: art photo `/assets/pharmacist-rahul.jpg` (manifest-public.md L58) |
| U3 | **P03 — Talent board, Hero** (`hero-visual`, 560×420) | Tint panel, caption "Photo: pharmacist in a bright community pharmacy" + "Skills that make a difference." / "Find your people. Find your fit." (`w3-p03-talent.js` L20–23) | `frontend_web/landing_next/public/assets/pharmacist-mina.jpg` | `PublicTalentBoardPage.tsx` / `hero.tsx`: art photo `/assets/pharmacist-mina.jpg` (manifest-public.md L68) |
| U4 | **P08 — Marketplace, Hero** (`hero-visual`, 560×420) | Tint panel, caption "Photo: white pharmacy coat, reference book, calculator, work bag and stationery on a pharmacy workroom table" + "Sell. Swap. Free." / "Give useful items another working life." (`w3-p08-marketplace.js` L26–29) | `frontend_web/landing_next/public/assets/marketplace/marketplace-hero.png` | `marketplace/page.tsx`: hero image `/assets/marketplace/marketplace-hero.png`, alt "White pharmacy coat, reference book, calculator, work bag and stationery arranged on a pharmacy workroom table" (manifest-public.md L120) |
| U5 | **P08 — Marketplace, Trust section** (`trust-photo`, 480×320) | Tint panel, caption "Photo: pharmacist wearing pharmacy workwear" (`w3-p08-marketplace.js` L50–51) | `frontend_web/landing_next/public/assets/marketplace/pharmacy-workwear-reference.jpg` | `marketplace/page.tsx`: trust section workwear photo `/assets/marketplace/pharmacy-workwear-reference.jpg` (manifest-public.md L124). **Note:** this asset was not in the task's five-asset list — it is a sixth real repo asset the manifest records; verify it at the tip the same way. |

**Swap rule for U1–U5:** replace the tint fill with the viewed image, keep the caption text underneath/overlaid as built (the captions are the code's own alt/copy), keep the panel bounds. Do not crop out the caption. Do not re-tint the photo violet.

### 2.2 CREATE — no panel in Figma; draw the panel, then swap once verified

These are gaps found by comparing the build scripts against the code/manifest — the photos are in the code but Figma never drew even a tint panel for them. The fixer draws the panel to match the code layout, then applies the same verified-swap rule as §2.1.

| # | Screen / section | Gap in Figma | Panel to create | Asset to use once verified |
|---|---|---|---|---|
| C1 | **P01 — Home, Hero, small photo** | Code renders TWO hero photos: `photo-main` (priya) + `photo-small` (david). Figma built ONE `hero-visual` panel only (`w3-p01-home.js` L22). The small photo is missing entirely. | Small overlapping photo panel beside/below the hero-visual, matching the code's `photo-small` placement (fixer to confirm placement from `landing-page.tsx` at the tip — do not guess the overlap). | `frontend_web/landing_next/public/assets/pharmacist-david.jpg` — `landing-page.tsx` `photo-small`: `<Image src="/assets/pharmacist-david.jpg" alt="Pharmacist in a community pharmacy" …/>`. **Note:** david was not in the task's five-asset list; it is a real code asset, so it belongs here. |
| C2 | **P01 — Home, Workspaces section** | Manifest (L42) records "team photo `/assets/personas/pharmacy-team.png`" in the persona rail. The build script (`w3-p01-home.js` L34–37) draws only persona chips + a summary line — **no team-photo panel at all**. | Team-photo panel in the Workspaces section, sized/placed per the code's workspaces rail (fixer to confirm from `landing-page.tsx` at the tip). | `frontend_web/landing_next/public/assets/personas/pharmacy-team.png` |
| C3 | **P01 — Home, Community section, photo 1** | Manifest (L46) records community photos `/assets/pharmacist-mina.jpg`, `/assets/pharmacist-rahul.jpg`. The build script (`w3-p01-home.js` L63–68) draws eyebrow, H2, body, chips and pill only — **no photo panels at all**. | Two photo panels in the Community section, per the code's community layout (fixer to confirm from `landing-page.tsx` at the tip). | `frontend_web/landing_next/public/assets/pharmacist-mina.jpg` |
| C4 | **P01 — Home, Community section, photo 2** | Same gap as C3. | Same as C3 (second panel). | `frontend_web/landing_next/public/assets/pharmacist-rahul.jpg` |
| C5 | **M1 — Welcome (/welcome), hero** | Code `frontend_mobile/app/welcome.tsx` requires `../assets/images/landing/pharmacist-priya.jpg` as the hero photo (confirmed in the recorded code-search fragment). The Figma build (`_build/w3-m01-m08.js` L9–21) draws title, sub, two buttons and an Explore card — **no photo panel at all**. | Hero photo panel at the top of the M1 welcome screen, per `welcome.tsx` layout (fixer to confirm at the tip). | `frontend_mobile/assets/images/landing/pharmacist-priya.jpg` (the mobile copy — do not substitute the web copy without checking they are the same image; verify the mobile file at the tip). |

### 2.3 KEEP — tint panel / placeholder stays, with reason

| # | Screen / section | What Figma shows | Why KEEP (no repo asset applies) |
|---|---|---|---|
| K1 | **P03 — Talent board, talent grid (4 cards)** | Talent-card component instances (`9:459`) with name / role / availability / skill chips / "View profile". No photo; avatar is the component's initials treatment. | No photo in the code's talent card — the card is text + initials avatar by design. Do not add a photo to a real person's card. See §5 for the sample-names flag. |
| K2 | **W41 — Find talent** | Talent example card, same pattern as P03. | Same as K1. Sample profile flagged in §5. |
| K3 | **M44 — Explore talent board** | Card "Sara Ahmed — Pharmacist · Gold Coast QLD · AHPRA verified" + note "Talent example uses the code's sample profile (Sara Ahmed) — replace with live board data when captured." (`w3-m37-m44.js` L78–79). No photo. | Same as K1. Sample profile flagged in §5. |
| K4 | **P05 — Organisation profile, cover** (`Organisation cover`, full-width tint panel) | Tint panel, caption "Organisation cover image — from the organisation profile" + "Organisation name" (`w3-p05-org.js` L14–17); about text: "Branding, cover image and profile details come from the organisation's own record." | The cover is **per-organisation data from that organisation's own record** (dynamic, slug-driven). No generic repo photo exists for it and none may be invented. Keep the tint panel labelled as dynamic. |
| K5 | **P14 — Marketplace listing detail, gallery** (`Listing gallery`, 640×480 tint panel) | Tint panel, caption "Listing photos — up to 6, from the seller" (`w3-p14-p15.js` L18). Tip change (§3.6 of the delta): placeholder copy "Image awaiting approval" → **"No photo available"**, recorded in the States frame (node `51:584` per `tip-update-p14-m47.md`) — the gallery node itself (`35:278`) holds only the structural caption. | Listing photos are **seller-uploaded, per listing** (up to 6). No repo asset can stand in for a seller's item photo. Keep the tint panel + the new "No photo available" state copy. Do not draw a fake item photo. |
| K6 | **P09 — Add marketplace item, wizard step "Item details & photos"** | Step card with chip "Photos (0/6)" + "Photos: up to 6 (JPEG, PNG, WebP)." (`w3-p09-add-item.js` L49–54). No image. | Seller-uploaded photos, empty state by definition. Nothing to swap in. |
| K7 | **M49 — New listing wizard (mobile)** | "Photos — Add clear photos of the actual item." step (`w3-m45-m53.js` L73). No image. | Same as K6 (mobile). |
| K8 | **M45 / M46 / M47 — Marketplace mobile (home, item detail, my listings)** | No hero/gallery photo panel drawn in Figma (`w3-m45-m53.js` has no photo/tint node for these screens). | No photo slot observed in the Figma build for the mobile marketplace screens, and the mobile marketplace host (`features/parity/marketplace.tsx`) was not re-read in this review (GitHub 429). **Do not add a hero photo to mobile on speculation.** Fixer: confirm against `marketplace.tsx` at the tip when GitHub is reachable; if the mobile code renders no hero image, this KEEP stands. |
| K9 | **P25 / P27 — Blog / News listing, hero `visual-card`** (560×300 tint panel) | Tint panel carrying brand lines ("Good ideas." / "Shared openly." / … for P25; "One profession." / "Many perspectives." / … for P27) + "People. Pharmacy. Possibility." (`w3-p25-p28.js` L21–23). | This is a **brand card, not a photo slot** in the Figma build — it carries the journal's own lines, and no repo photo is assigned to it in the manifest or code records. Do not force a pharmacist photo into it. |
| K10 | **P25 / P27 — article cards; P26 / P28 — article detail** | Example article card is text-only ("Article title — from the publishing service", excerpt, author · read time · topic). Article detail body notes "rich content from the publishing service, with cover image, headings and links" (`w3-p25-p28.js` L57) — no cover panel drawn. | Article covers are **API/publishing-service data per article**. No repo asset covers them; inventing a cover would misrepresent a real article. Keep text-only / keep the cover note as a label. (Seed data in `backend/public_hub/editorial_content/launch-guides.json` references `pharmacist-priya.jpg` / `pharmacist-david.jpg` / `pharmacist-mina.jpg` as `cover_asset` defaults — that is seed fallback data, not a per-article cover to draw; do not use it to assign photos to article cards.) |
| K11 | **P22 / P23 / P24 — Community hubs, hub detail, hub post** | Text-only heroes ("Find your community.", "Pharmacist Hub", …). No photo panel drawn (`w3-p22-p24.js` L14–41). | No photo slot in the Figma build and none recorded for the hubs pages in the manifest. Keep as built. |
| K12 | **All dashboard + mobile screens — avatars** (TopBar, ShellHeader, profile screens, chat, team lists, W1/W2 ratings, M20/M21/M62/M71) | **InitialsAvatar** component (manifest-dashboard-mobile.md L31, L36, L39) — initials in a tinted circle, by design. No photographic avatar anywhere in the build. | Initials are the code's avatar treatment (`InitialsAvatar` shared component). Real user photos do not exist in the repo and must never be invented. Keep initials everywhere. |
| K13 | **P44 — Share QR; P40 — Account deletion state; P29 — Learning; P06/P07 — Pricing; P31/P32 — auth** | P44: QR shown as a labelled tint placeholder — "no fake QR pattern drawn" (state-wave3). P40: DELETION_PENDING text in a tint panel (state, not a photo). P29/P06/P07/P31/P32: no photo panel. | None of these is a photo slot: QR placeholder must stay a labelled placeholder (a drawn QR would be a fake code); P40's panel is a state banner; the rest have no image in code or Figma. Keep as built. |

## 3. Full inventory of image usages (23 rows)

Every place in the 222-screen mirror where a photo/image (or its absence) was found. "Figma state" is from the build scripts / state records, since live Figma metadata was rate-limited (§0).

| # | Screen | Section / element | Figma state | Code image | Decision |
|---|---|---|---|---|---|
| 1 | P01 Home | Hero `hero-visual` 560×420 | Tint panel + caption | `pharmacist-priya.jpg` (photo-main) | **USE** (U1) |
| 2 | P01 Home | Hero small photo | **No panel** | `pharmacist-david.jpg` (photo-small) | **CREATE** (C1) |
| 3 | P01 Home | Workspaces persona rail | **No panel** (chips only) | `personas/pharmacy-team.png` | **CREATE** (C2) |
| 4 | P01 Home | Community photo 1 | **No panel** (chips only) | `pharmacist-mina.jpg` | **CREATE** (C3) |
| 5 | P01 Home | Community photo 2 | **No panel** (chips only) | `pharmacist-rahul.jpg` | **CREATE** (C4) |
| 6 | P02 Shifts board | Hero `hero-visual` 560×420 | Tint panel + caption + skill badges | `pharmacist-rahul.jpg` | **USE** (U2) |
| 7 | P03 Talent board | Hero `hero-visual` 560×420 | Tint panel + caption | `pharmacist-mina.jpg` | **USE** (U3) |
| 8 | P03 Talent board | Talent grid, 4 cards | Component instances, initials avatar, no photo | None (text + initials) | **KEEP** (K1) |
| 9 | P05 Org profile | `Organisation cover` full-width | Tint panel + caption | Per-org cover (dynamic) | **KEEP** (K4) |
| 10 | P08 Marketplace | Hero `hero-visual` 560×420 | Tint panel + caption | `marketplace/marketplace-hero.png` | **USE** (U4) |
| 11 | P08 Marketplace | Trust `trust-photo` 480×320 | Tint panel + caption | `marketplace/pharmacy-workwear-reference.jpg` | **USE** (U5) |
| 12 | P09 Add item | Wizard "Item details & photos" | "Photos (0/6)" chip, no image | Seller-uploaded (up to 6) | **KEEP** (K6) |
| 13 | P14 Listing detail | `Listing gallery` 640×480 | Tint panel + caption; "No photo available" state in States frame | Seller photos (up to 6) | **KEEP** (K5) |
| 14 | P25 Blog / P27 News | Hero `visual-card` 560×300 | Tint panel with brand lines | None (brand card) | **KEEP** (K9) |
| 15 | P25/P27 article cards; P26/P28 article detail | Article cover | No cover panel drawn | API per-article cover | **KEEP** (K10) |
| 16 | P22/P23/P24 Hubs | Heroes | Text-only, no panel | None recorded | **KEEP** (K11) |
| 17 | W41 Find talent | Talent example card | No photo, initials avatar | None (sample profile) | **KEEP** (K2) |
| 18 | M1 Welcome | Hero | **No panel** | `pharmacist-priya.jpg` (mobile copy) | **CREATE** (C5) |
| 19 | M44 Explore talent | Talent card (Sara Ahmed) | No photo, initials avatar | None (sample profile) | **KEEP** (K3) |
| 20 | M45/M46/M47 Marketplace mobile | Home / item detail / my listings | No photo panel drawn | None confirmed (verify at tip) | **KEEP** (K8) |
| 21 | M49 New listing wizard | Photos step | Text step, no image | Seller-uploaded | **KEEP** (K7) |
| 22 | All W + M screens | Avatars (headers, profiles, chat, lists) | InitialsAvatar (initials circle) | None (initials by design) | **KEEP** (K12) |
| 23 | P44 Share QR (+ P40 state panel) | QR / state placeholders | Labelled tint placeholder, no fake QR | None | **KEEP** (K13) |

Screens with **no image usage at all** (checked, nothing to decide): P04, P06, P07, P10–P13, P15–P21, P29–P43 (except P44 above), P45–P49; W1–W40, W42–W62 (except W41 above); M2–M43, M48, M50–M115 (except M44–M49 above). M112–M115 (new: shift-reviews, timesheet detail, other-staff More, location clock-in) have no photo slot in their build scope.

**P14 note (delta §3.6, new photo-state in scope):** the tip changed the no-photo placeholder copy from "Image awaiting approval" to **"No photo available"**. The Figma build has no gallery photo node holding that copy — it is recorded in the States frame (`51:584`). Decision: KEEP the tint gallery + keep the "No photo available" state as recorded; the fixer must not "fix" this by drawing a photo. If a future tip changes the gallery to render a real seller photo, that is a new decision, not this one.

## 4. P03 talent profile names — SAMPLE data, flagged (do not invent identities)

From `state-wave3.json` (P03 record) and `_build/w3-p03-talent.js` L44–48, the four talent cards are:

| Card | Name as drawn | Role / availability as drawn |
|---|---|---|
| 1 | **Sara Ahmed** | Pharmacist · AHPRA verified — Available Sat–Sun — Compounding / Vaccination |
| 2 | **Mina** | Pharmacist · AHPRA verified — Available weekdays — Vaccination / Diabetes care |
| 3 | **Rahul** | Pharmacist · AHPRA verified — Available Sat–Sun — Compounding / FRED |
| 4 | **Priya** | Pharmacist · AHPRA verified — Available weekdays — Vaccination / Compounding |

**These are SAMPLE data from the code assets, not real people.** `Sara Ahmed` is the code's Card/Talent default sample profile; `Mina`, `Rahul` and `Priya` are first names taken from the pharmacist photo asset filenames (`pharmacist-mina.jpg` etc.), not from live board data. The live board had 4 profiles at the #281 check, but live identities were never captured. **Flag stays:** replace all four names with live board data when it is captured; do not invent surnames, photos, or identities for Mina/Rahul/Priya; do not attach the mina/rahul/priya photos to these cards as if the photos were those people — the hero photos are illustrative brand photography, and the card names are placeholders. Same flag applies to **W41** and **M44**, which reuse the Sara Ahmed sample profile ("Read public pharmacy talent profiles." / talent example card).

## 5. What the fixer needs (handoff)

1. **Unblock verification first:** GitHub 429 at review time — re-run `get_file_contents` at full SHA `567ff2081726161590b4cc8e980d64bd5a6a3992` for the 8 paths in §0, decode base64, **view each image** (check: it is a real photo, correct subject — pharmacist / team / workwear flat-lay as the alt text says — not a placeholder, logo, or wrong image). Record the viewed result per asset in the fix report. Any asset that 404s or cannot be viewed stays UNVERIFIED and its panel stays tinted.
2. **Then apply, in this order:** (a) the 5 USE swaps (§2.1) — replace tint fill with the viewed image, keep caption + bounds; (b) the 5 CREATE panels (§2.2) — draw the panel per the code layout confirmed at the tip, then swap in the viewed asset; (c) re-check P01 as a whole, since it takes 5 of the 10 changes (U1 + C1–C4) and its hero/community sections are the most photo-dense part of the mirror.
3. **Do not touch:** anything in §2.3 (KEEP), the P03/W41/M44 sample names (§4), any token/variable/component, or the P14 "No photo available" state.
4. **Live-Figma confirmation owed:** panel node IDs in §2 were taken from build scripts/state records (e.g. P14 gallery `35:278`, P14 States `51:584`, P03 talent component `9:459`); confirm each live before editing, Figma rate limit permitting.
5. **Not in this review's scope / still open (carried, not decided here):** dark-mode check; M106 Filters Pill-vs-button gate; ShiftBoardPreview mobile empty copy on M83; black-fill rebind repair (separate pass — note: the Dashboard + Mobile file's tint/hero panels are not photos, but any photo panel added there, e.g. M1, must use Dashboard-file variable IDs `2:x`, never Public-file `3:x`); live verification against the deployed site (pending the shared-account deploy).

## 6. Evidence index (what this review actually read)

- `full-pass/delta-567ff208.md` — read in full (§3.6 P14 "No photo available"; §4 screen mapping; §5 contradictions/P10 unchanged).
- `NOTES-for-review.md` §2 — real photos open item; P03 sample names; W41/M44 Sara Ahmed flag.
- `state-wave3.json` — 222 screen records; P01/P02/P03/P05/P08/P14/P22/P25/P26/W41/M1/M44/M45/M46 `sourceWon` + builder notes quoted in §2–§4.
- `manifest-public.md` — P01 hero/community/workspaces photos (L37–46), P02 rahul (L58), P03 mina (L68), P08 hero + workwear (L120–124), logo asset note (L18).
- `manifest-dashboard-mobile.md` — InitialsAvatar shared component (L31–39); M45 marketplace (L239).
- `_build/w3-p01-home.js`, `w3-p02-shifts.js`, `w3-p03-talent.js`, `w3-p05-org.js`, `w3-p08-marketplace.js`, `w3-p09-add-item.js`, `w3-p14-p15.js`, `w3-p22-p24.js`, `w3-p25-p28.js`, `w3-p29-p30.js`, `w3-m01-m08.js`, `w3-m37-m44.js`, `w3-m45-m53.js` — every tint panel, caption and gap cited above comes from these scripts.
- `full-pass/tip-update-p14-m47.md` — P14 gallery node `35:278`, States frame `51:584`, "No photo available".
- Figma `get_metadata` (Public file) — one successful call: top-level pages listed in §0; page-level metadata rate-limited on the next call.
- GitHub — `search_code` results were **discarded as evidence for repo scoping** (the tool returned global cross-repo hits, e.g. 1,904 for `marketplace-hero`, 902,144 for `Sara Ahmed`); only the code fragments it returned for paths inside this repo that match the manifests were used as pointers, not as verification. `get_file_contents` at the tip: short ref unresolvable, full SHA 429 — **hard stop, no retries**.
- Local clone `~/workspace/chemisttasker-figma-build/repo` — **not used**, per task instruction; no file in it was opened or viewed for this review.
