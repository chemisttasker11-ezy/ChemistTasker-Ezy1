# ChemistTasker social launch — FINAL JUDGEMENT — 2026-12-02

**Judge:** independent final reviewer (senior, pharmacy background). I did not make any of these files. I viewed the actual fixed files listed below — nothing in this judgement passes on the maker's word alone.
**No accounts created, nothing posted, nothing uploaded, nothing changed live by this judgement.**
**Standard applied (Eslam, 2026-12-02):** thoughtful, not rigid. The first review was too strict. Do not be too salesy, and do not be too strict. Keep what is true, say it clearly, cut only hype and promises not true yet.

## What I viewed and checked

- `marketing-review-2026-12-02.md` (the first review, read in full)
- `social-launch-pack/launch-copy-v2.md` (read in full)
- Banners: `banners/linkedin-banner-v2-1128x191.png`, `banners/facebook-cover-v2-1640x624.png` — viewed, and measured with PIL (dimensions, lockup/tagline bounding boxes, strip heights)
- Profiles: `profiles/linkedin-profile-1024.png`, `profiles/linkedin-profile-light-bg-1024.png` (full size), `compare-48px-symbol.png`, `compare-48px-lockup.png`, `compare-32px-symbol.png`, `compare-32px-lockup.png` — all viewed
- All 20 post graphics in `posts-v2/` — every file viewed (LinkedIn 01–05, Facebook 01–05, Instagram 01–05, TikTok 01–05), plus v1 LinkedIn 01 for the font comparison
- Logo kit `~/workspace/chemisttasker-logo-kit/` — README rules read; MD5 comparison of profile files against kit files
- Independent checks run by me: bio/caption character counts (Python `len()`), grep for banned words / staging links / prices, MD5 v1-vs-v2 for all 20 posts, `fc-list` for Inter/Outfit, TikTok safe-zone measurement on all 5 stills

## Corrections applied — verified, not assumed

- **"Australia's two-sided board" is NOT banned.** It is a plain factual line: the board is two-sided and is Australian. V2 keeps it in Post 1 (graphic + all four captions) with no "the only", "leading" or "first" anywhere in the captions. My grep confirms the only occurrences of "the only"/"leading" in `launch-copy-v2.md` are in the change-log paragraph *describing* the ban, not in any caption or bio. Correct.
- **"Shifts go live here" — idea kept, placement fixed.** Post 5 now reads "Shifts and availability go live on the board, on chemisttasker.com.au" with "Follow here for updates" kept for the feed. Correct.
- **Post 2 promise removed.** V1's "reach locums who are already saying they're available" is gone. V2 says how it works: owners post a shift with date, hours and location; locums in the area who have posted availability *can be matched* by area and availability. Conditional, honest at 0 followers. Correct.
- **"Post. Match. Cover." is supported — with the status recorded honestly.** Matching by area and availability is **user-confirmed by Eslam (2026-12-02), NOT code-verified** — no code in this workspace was checked for a matching engine, and this judgement does not claim otherwise. Post 4 explains matching only as "by area and availability" in every caption and graphic. No algorithmic/AI/automated-matching claim is made. On that basis the line stands. If a later code/product check contradicts it, Post 4 must be revisited.
- **Tone:** v2 copy is plain, factual, Australian English. No price, no launch date, no coverage claim, no follower/reach promise anywhere (grep: zero `$` signs, no staging link, no superlatives in any caption or bio). Good.

## (i) LinkedIn banner v2 — GO

- Viewed: 1128×191 exact. Full colour lockup centred on white; message centred below it ("Owners post shifts. Locums post availability. / At the same time. / chemisttasker.com.au"); four-colour strip at the bottom.
- Measured: strip is **24 px** (spec: 24 px — met). Lockup is **189 px wide × 78 px tall**, centred (x470–658). Message spans x297–830 (26–74%), inside the outer-15% safe zone. Nothing in the bottom-left 200×80 px (logo-tile overlap zone). Nothing at the far left/right edges where mobile crops.
- **Deviation — ACCEPTED:** the lockup is 80 px tall, not 60% of the banner width. The 60% spec was geometrically impossible: the lockup is 2.42:1, so 60% wide (677 px) would be ~280 px tall in a 191 px banner. The maker was right to refuse it. The lockup at 189 px wide also clears the kit rule "Lockup: minimum 120 px wide".
- Colours are kit-correct (navy headline, purple #421CAD only for "At the same time.", navy URL). The wordmark is the original logo pixels, purple-R/blue-x intact.
- Polish note, **not blocking**: a future re-render could grow the lockup to ~100 px tall by tightening the message leading, but the banner is legible on desktop as-is and the message — not the wordmark — carries the meaning on mobile. Do not hold the launch for this.

## (ii) Facebook cover v2 — GO

- Viewed: 1640×624 exact (2×, spec met — v1 was 820×312). Full colour lockup centred, tagline below it, website below that, four-colour strip at the bottom.
- Measured: strip is **48 px** at 2× (spec: 48 px — met). Lockup is **802 px wide = 48.9%** of width. Tagline ("Locum pharmacist shifts & pharmacy staffing — Australia") is **one line, 1,100 px = 67.1% of width**, centred (x270–1369), in the single LinkedIn tagline wording everywhere. Website line centred below it.
- **Deviations — ACCEPTED:** (a) lockup 50% of width, not ~55% — visually balanced, no harm; (b) tagline at y407–444, straddling the bottom edge of the vertical middle third (208–416) by 28 px, and sitting ~8 px inside the mobile side-crop boundary (middle ~68% survives). This is tight but it fits: the tagline is inside the 70%-max-width spec, and I checked the desktop profile-pic overlap — the tagline starts at x270 while the pic circle's right edge at that height is ≈x230, so there is clearance. If it is ever re-rendered, narrowing the tagline to ~64% of width would buy comfort margin. Not a reason to block.
- No text is cut, no overlap, no spelling error. The cover reads as one clean line: what it is, where to go.

## (iii) Instagram creation (when retried, Meta-first, fixed bio) — GO

- Bio verified by me with Python `len()`: **130 characters, limit 150, 20 spare** — "Join early access — link in bio. A two-sided board for pharmacy locums in Australia. Owners post shifts. Locums post availability." CTA first, plain, true. The v1 bio (163) is gone.
- Profile file: `instagram-profile-320.png` (320×320), kit-correct symbol on white. All 5 Instagram v2 graphics viewed: clean, legible, correct copy, URL pulled up under the body text.
- **Route — Meta-first, as specified:** create/convert to a Professional (Business) Instagram account, then link it to the ChemistTasker Facebook Page from Meta Business Suite / Facebook Page, in the same business portfolio, with full control of the Page. **Do not retry the standalone email signup.** Reason: Instagram already rejected `info@chemisttasker.com.au` on standalone submit ("Input Mobile number or email address is invalid"). The reason for that rejection is unknown — it may be a flag on the email after the failed attempt — so repeating the same standalone path is the wrong retry. Meta-first avoids it. (For the record: standalone-first is valid in principle and linking *can* be done after creation — Instagram Edit profile > Page, or Facebook Page Settings > Linked accounts > Instagram, or Meta Business Suite > Settings > Instagram accounts — changeable/disconnectable, one Instagram to one Page. Meta-first is simply the cleanest business route here, and the one to use after a failed standalone attempt.)
- **Conditions on the GO:** use the v2 bio exactly as written; verify at setup that the bio link is clickable on the Business account at 0 followers (if it is not, the bio still works and the website name is in the captions); DOB 29/09/1989 already entered, password already in Secure Vault — no new credentials needed. **Do NOT start business verification** — it needs Eslam's legal entity details/documents (see below).
- Facebook Page first was the right order: there is now a Page to link Instagram to, with full control.

## (iv) TikTok — DEFER (the launch, not the assets)

- The assets themselves **pass**: all 5 TikTok v2 stills viewed and measured — content sits at y478–1443 of 1920 on every one, so the top 250 px and bottom 350 px safe zones are clear; the navy URL pill sits inside the safe zone; "Australia" is dropped from the panel; bio verified **79 characters, limit 80** (1 character spare — fragile, do not edit the bio without recounting); profile file `tiktok-profile-v2-1024.png` is 1024×1024 and MD5-identical to the kit profile file (the v1 200×200 floor is fixed).
- **Why defer anyway:** TikTok is video-first. Five stills as the debut will be buried by the algorithm and will spend the new-account window on a format the platform does not reward. Nothing about the stills is misleading — this is a sequencing call, not a truth call — but one 15–30 s vertical video changes the outcome materially and is a small lift. Defer posting until that video exists.
- **Narrow allowance:** claiming/securing @ChemistTasker now as a Business account linked to the Page (Meta-first, same portfolio) is fine if Eslam wants the handle held. Do not publish the five stills as the TikTok debut. The stills are good to reuse later as a carousel alongside video.
- TikTok bio-link clickability at 0 followers on a Business account is still unverified — verify at signup, as the v2 copy already flags.

## (v) Publishing the 5 launch posts (v2 copy + v2 graphics) — GO — LinkedIn first

- **All 20 graphics viewed by me.** No typos, no clipped text, no cut-off headlines. Copy on the graphics matches `launch-copy-v2.md` on every post I checked. Bottle enlarged (LinkedIn 01: 270 px = 22.5% of width, spec ≥18% — met); URL pulled up under the body copy; bottom whitespace is generous but reads as clean, not unfinished, and the colour strip anchors the bottom.
- **Fonts:** Inter + Outfit are installed on the build machine (`fc-list` confirms both); all 20 v2 files differ from v1 by hash; the v1→v2 render difference is visible (v1: small bottle top-left, URL stranded bottom-left, wide DejaVu letterforms; v2: larger bottle, tight geometric Outfit-style headlines, Inter-style body). I cannot prove font identity from pixels alone and there is no render script in the pack to audit — but the visible result is on-brand and legible, and that is what a reader sees. Not a blocker.
- **Copy checks (mine, not the maker's):** every caption carries a real CTA (early-access waitlist), #ChemistTasker is present on every post (26 occurrences in the file, max 5 hashtags per post), UTM links are present per platform (LinkedIn ×6, Facebook ×6, Instagram ×1 bio link, TikTok ×1 bio link), LinkedIn captions say "link in the first comment" with the 123-character first comment specified, Instagram/TikTok say "link in bio". Captions are platform-native rewrites, not identical copies. No staging link anywhere. No price, date, coverage, reach or follower promise anywhere.
- **Pharmacy judgement:** a pharmacist or pharmacy owner can trust this. It is clear what ChemistTasker does (owners post shifts, locums post availability, at the same time), who it is for (both sides, named separately in Posts 2 and 3), and what to do next (join the early-access waitlist at chemisttasker.com.au). Nothing is misleading to a clinician or owner: no claim of shifts already available, no audience promised, no rate or pay claim, no clinical claim at all. Post 3's "instead of messaging pharmacy after pharmacy" is a fair description of the value, not a promise. The one claim that needs care — matching — is hedged correctly ("can be matched", "matching is by area and availability") and its status is recorded honestly above.
- **Order: LinkedIn first**, then Facebook, then Instagram once created. LinkedIn is the paying side (owners/managers), the page is already live, and the banner + profile swap make it presentable. Facebook second (locums and owners; the Australian pharmacy community lives here). Instagram third once the account exists. TikTok posts deferred per (iv).
- **Value posts 6–7** (outlines only in v2) are not part of this GO — they need Eslam's approval of the angle before either is drafted in full. That is correct; do not treat the outlines as approved copy.

### Conditions before Post 1 goes out (all small, none a rework)

1. **LinkedIn profile swap** (see below) — do this first; it is the most visible fix.
2. **Upload the v2 banner and v2 cover** and verify in public view, desktop + phone, before Post 1.
3. **Facebook category change** (see below).
4. **Fix the pack docs:** `README.md` and `launch-checklist.md` still describe the v1 files (old banner/cover filenames, `posts/` not `posts-v2/`, `tiktok-profile-200.png`, old bios, and the checklist says Facebook is "not yet created" when it is live, and that the LinkedIn logo "is the colour version" when the live image is the gradient lockup). Anyone following the checklist today would upload the wrong files. Update both docs to name the v2 files and the true live state before anyone else uses the pack. This is a governance fix, not a reason to re-make any asset.
5. **Eslam approves the exact caption + graphic for Post 1** (standing rule — approval covers only what was shown).
6. Open check, not a blocker: the public shifts + talent boards were last reported stuck on loading (19 Nov 2026) and were **not** re-verified in this judgement. The v2 CTA sends traffic to the early-access waitlist on the website, and Post 5 promises shifts go live "on the board" in future — both are fine as written — but do not present the boards as live until they are re-verified loading.

## LinkedIn profile pic — DECISION: symbol-only kit-correct file goes live

**Live now should be `profiles/linkedin-profile-1024.png` (symbol only, navy bottle on white). Retire the gradient lockup.**

Evidence, all mine:
- `linkedin-profile-1024.png` is **MD5-identical to the kit file `profile-square-1024-white.png`** (0ca4d2cf8e3a9ac27c7d72d9de6fc55a) — it is the kit's own avatar file, not a remake. The same file is already the Facebook profile and the TikTok v2 profile, so this also fixes the cross-platform inconsistency.
- Kit rule (README): **"Lockup: minimum 120 px wide. Below that, use the symbol only"** and symbol = "avatars, small spaces". LinkedIn shows avatars at ~32–48 px — far below the lockup minimum.
- I viewed the comparison renders: at **48 px the symbol is clearly a bottle with a tick; the lockup is an unreadable smear** with the bottle a dark blob. At **32 px the symbol is still recognisable; the lockup is illegible**. This is decisive, not a matter of taste.
- The current live file (`linkedin-profile-light-bg-1024.png`, indigo #421CAD → blue #028DE0 gradient, white wordmark, navy bottle) is a third, undocumented variant the kit does not contain: colour bottle + white wordmark + all-white Rx on a gradient background. Viewed full-size, the navy bottle melts into the indigo left half and the lockup occupies only the middle band with large empty gradient above and below. It is not kit-correct and it fails hardest exactly where LinkedIn shows it smallest.
- Swap is a 5-minute upload. Keep the gradient file in `profiles/archive/` for the record, alongside the other four retired variants already there — do not delete it, do not re-upload it.

## Facebook category change — APPROVED

**Primary: Employment Agency. Secondary: Pharmacy / Drugstore.** (Current live: primary Pharmacy / Drugstore, secondary Employment Agency — swap them.)

- ChemistTasker is not a pharmacy: no medicines, no shopfront, no dispensary, no opening hours. Primary "Pharmacy / Drugstore" files the Page in "pharmacy near me" searches and offers pharmacy-type fields, attracting people looking to fill a script, not to hire or find locum work. That is a trust failure, not a taxonomy quibble.
- "Employment Agency" matches what the business does (matching employers with workers); "Pharmacy / Drugstore" as secondary keeps the pharmacy-sector signal for search.
- Reversible, no cost, no followers/posts/reviews lost. Admin does it in Page > Edit details / About > Categories, or Meta Business Suite > Settings > Page info. Do it before Post 1. A third category only if a genuinely fitting label is offered in the editor — do not force one.

## LinkedIn — keep Staffing and Recruiting; Specialties keywords

- **Industry: keep "Staffing and Recruiting".** It describes the business model and is the industry buyers filter by. Correct as-is.
- **Specialties field (currently empty) — fill it.** The suggested list is right with one swap:
  `locum pharmacist, pharmacy staffing, community pharmacy, pharmacy workforce, locum cover`
  The first four are searchable, accurate terms. I swap the suggested fifth, "Award-compliant cover", for "locum cover": Award compliance is a trust claim that belongs in About, not a keyword field; "locum cover" is what owners actually search. The swap is a recommendation, not a blocker — the list as suggested would not be wrong enough to hold the launch.

## Business verification — RECORDED, do not start

- Done **once** in Meta Business Suite > Security Center > Start verification, covering both Facebook and Instagram in the same business portfolio: legal business name/address/phone/website exactly as registered, confirm via email/phone/domain, upload official documents if Meta cannot match (registration, tax document, bank statement, etc.), decision up to 14 business days.
- Different from blue-tick / Meta Verified subscription; separate and not required.
- **Do NOT start it** — it needs Eslam's legal entity details/documents, which this judgement does not have.

## Instagram — state recorded

- Account **not created**. Instagram rejected `info@chemisttasker.com.au` on standalone submit ("Input Mobile number or email address is invalid"). DOB 29/09/1989 entered; password saved in Secure Vault. **Do NOT retry standalone without a decision** — see (iii) for the Meta-first retry route.

## Deviations — summary

| Deviation | Verdict |
|---|---|
| LinkedIn banner lockup 80 px tall, not 60% wide | **Accepted** — 60% wide is geometrically impossible in a 191 px banner (would be ~280 px tall); lockup clears the kit 120 px minimum |
| Facebook cover lockup 50% of width, not ~55% | **Accepted** — visually balanced, no harm |
| Facebook cover tagline y≈407–444, at the edge of the middle third; ~8 px inside the mobile crop boundary | **Accepted** — inside the 70% max-width spec, no profile-pic overlap; narrow to ~64% if ever re-rendered |
| TikTok bio 79/80 characters (1 spare) | **Accepted, flagged** — valid, but do not edit without recounting |
| Pack README/checklist still point at v1 files | **Must fix before handover** (see condition 4 above) — docs only, no asset rework |

## Overall

**GO for LinkedIn, Facebook and Instagram launch with the v2 pack; DEFER TikTok posts until one short video exists.** The v2 fixes are real and verified by viewing, not by trust: the false reach promise is gone, the feed/board placement is correct, the bios fit, the banners and covers are safe-zone correct, the profile decision is settled by the kit rules and by what is actually legible at 32/48 px, and the copy is plain, factual and honest to a pharmacist reader. The remaining work is uploads, a category swap, a profile swap, a docs correction, and Eslam's approval of Post 1 — not another remake.
