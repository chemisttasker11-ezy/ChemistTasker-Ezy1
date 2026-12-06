# ChemistTasker — Brand Identity v2 (DRAFT)

**Status:** DRAFT for Eslam's review. Full professional version, 1 December 2026. Decisions §§20–22 DECIDED 1 December 2026 (see §§20–22); the decided set is applied throughout this document.
**Set:** A — "Checked, in navy" — DECIDED 1 December 2026 (the set Eslam picked, confirmed as the brand set).
**Supersedes:** v1 (`chemisttasker-brand-identity.md`, §§1–9): this document replaces §§1–9 and adds §§10–22. V1 remains the audit record; nothing in v1's measured facts is re-stated here without re-checking it.
**Scope:** identity design only. Read-only on GitHub. Nothing merged, closed, commented on, or changed in the repo. No repo file was edited to produce this draft.
**Logo:** KEPT and optimised, never replaced, never redrawn. No new mark.

## How to read this document

- **Measured** = checked against a source named in the line (a repo file at head `1f00f6b4`, a file in `~/workspace`, or a script run for this draft). **Judgement** = a design call, labelled as such.
- Every example line in §§2 and 11–21 uses **only real copy from the repo** (`frontend_web/landing_next/app/landing-page.tsx`, `frontend_web/landing_next/app/persona-data.ts`, `frontend_web/src/pages/PricingPage.tsx`) or real product facts from the code inventory. No invented testimonials, no invented statistics, no lorem ipsum. Where a template needs a fact the repo does not supply (a date, a suburb, a rate), the slot is marked `[FILL: …]` and left empty.
- **Decisions §§20–22 are DECIDED (1 December 2026).** They were open decisions in the earlier draft; Eslam has now ruled on all three — fonts: Inter + Outfit; tokens: logo-pixel values; look: Set A navy replaces the dashboard purple. §§20–22 record both options and the decision. Nothing in this draft silently picks a side beyond those decisions.
- Figma component names are given in `Code` form (e.g. `Button/Primary`) wherever a component is specified, so the Figma library build can use this document directly (§19).

## Sources read for this draft (measured)

| Source | What was taken from it |
|---|---|
| `chemisttasker-brand-identity.md` (v1, 214 lines) | Logo audit, Set A palette, contrast tables, §9 components — re-verified (§4) |
| `chemisttasker-brand-tokens.css` (v1) | Token names and component CSS carried forward and extended (§18) |
| `chemisttasker-code-inventory.md` (repo head `1f00f6b4`) | Architecture, routes, themes, tokens, icon sets, asset lists |
| `frontend_web/landing_next/app/landing-page.tsx` (20,456 bytes, head `1f00f6b4`) | Headline, hero copy, feature copy, board copy, FAQ, final CTA, footer |
| `frontend_web/landing_next/app/persona-data.ts` | Persona headings, details, benefits, tools, workspace titles, steps |
| `frontend_web/src/pages/PricingPage.tsx` (21,819 bytes) | Pricing copy, cancellation policy, footer line |
| `~/workspace/chemisttasker-logo-kit/README.md` | Logo kit structure, variants, sizes, rules |
| Contrast script run for this draft (Python WCAG 2.2, 1 Dec 2026) | Every ratio in §4 re-computed from the hex values; v1's numbers confirmed except where noted |

---

# PART ONE — THE BRAND

## 1. Brand story

ChemistTasker exists because a pharmacy that cannot cover a shift loses more than a day. It loses the pharmacist who would have worked it, the team that has to stretch, and the patients waiting at the counter. The old way to cover a shift was a phone tree, a group chat, and whoever happened to answer first. The old way to find locum work was the same phone tree from the other end.

ChemistTasker is a pharmacy workforce platform where **everybody posts from both sides, at the same time**. Pharmacy owners post shifts on the shifts board. Locum pharmacists and pharmacy staff post their availability on the talent board. Nobody waits for the other side to go first. Post a shift, post your availability, and the match is already in motion.

The two public boards tell the story: the shifts board ("Find pharmacy work around the life you actually have") and the talent board ("Find pharmacy people, not another pile of CVs"). The brand's job is to make those two boards feel like one place, and to make posting feel as ordinary as writing the roster.

### Mission

To keep Australian pharmacies staffed and pharmacy people working, by letting both sides post first, so cover is found before the gap becomes a crisis.

### Vision (judgement, for Eslam to confirm or cut)

A day when no Australian pharmacy closes a counter for want of a pharmacist, and no pharmacist who wants work spends a day waiting for a phone call.

### Values

1. **Both sides post first.** The marketplace only works when owners and workers move at the same time. The brand never asks one side to wait for the other, in copy, in product, or in pricing.
2. **Pharmacy first.** Everything is built around pharmacy work: AHPRA registration, rosters, dispensary teams, the children's dose calculator. The brand never pretends to be a general job board.
3. **Dates and pay up front.** A shift without a date, a time, a place and a rate is not a listing, it is a rumour. The brand puts the deciding facts where the reader can see them before anything else.
4. **The team behind the shift.** A locum is not a warm body. The brand shows the person, the role, the availability and the work that follows (roster, chat, invoice) as one connected working day.
5. **Plain words, kept promises.** Short sentences. No jargon a pharmacist would have to guess at. No fee that appears later. Pricing says "No hidden fees" and "Only pay when a shift is successfully filled." The brand must never write a line that contradicts either sentence.

### Personality

A pharmacist who has done the shift before. Calm, direct, practical, and on the pharmacist's side of the counter, whether the reader is the owner or the locum. It never sounds breathless or corporate. Confident without boasting: the brand states what the product does and stops.

| Trait | Sounds like | Never sounds like |
|---|---|---|
| Direct | "Post a shift." / "Post your availability." | "Unlock the future of pharmacy staffing!" |
| Practical | Dates, times, places and rates first | Vague promises about "connection" |
| Warm, not soft | "Good teams stay in the loop." | "Your pharmacy family ❤️" |
| Professional | AHPRA, roster, invoice — named properly | Slang, memes, winking at the reader |
| Even-handed | Owner and locum get equal weight, equal space | One side as the hero, the other as the audience |

### Positioning

**For** Australian pharmacy owners, pharmacists, pharmacy assistants, technicians, interns and students, **ChemistTasker is** the pharmacy workforce platform **where both sides post first** (owners post shifts, workers post availability) **so** cover is found and work is found in the same place, on the same day, **unlike** generic job boards (one side posts, the other waits) and phone-tree cover (nobody posts at all).

**Competitive edge, stated plainly (judgement, grounded in the product — not a surveyed market claim):** the two-sided post is the differentiator. Generic job boards are one-sided by design (one side posts, the other waits); ChemistTasker is the board where the talent board is as much a first-class surface as the shifts board, and where a pharmacist's availability post is a listing, not a profile buried three clicks deep. Do not write "every other board in this market is one-sided" in customer-facing copy until that claim is checked against named competitors — the draft states the product difference, not a market survey.

---

## 2. Voice and tone

### 2.1 The voice, in one paragraph

Write like a pharmacist who has done the shift before and is now writing the note for the next person on. Short sentences. Real nouns in every heading. Dates, times, places and rates before adjectives. Say what happens next, and who does it. If a sentence would not survive being read aloud in a dispensary at 8:30 in the morning, cut it.

### 2.2 Owner vs locum — same voice, different job to do

The voice does not change between audiences. The **job** changes. The owner needs to feel the gap closing; the locum needs to feel the work coming to them. Both columns anchor on real repo copy.

| | Owner (pharmacy owner, manager, organisation) | Locum / worker (pharmacist, assistant, technician, intern, student, explorer) |
|---|---|---|
| **Reader's question** | "Who can cover this gap, and how fast?" | "What work fits my life, and what does it pay?" |
| **Lead with** | The gap, then the cover | The shift, then the fit |
| **Anchor lines (real copy)** | "See the gap. Keep the pharmacy moving." · "A clear path from a roster gap to confirmed cover." | "Keep your next shift within reach." · "Find pharmacy work around the life you actually have." |
| **Verbs** | Post, spot, ask, widen, confirm, roster | Find, browse, publish, plan, confirm, invoice |
| **Facts first** | Date, role, pharmacy, rate | Date, location, timing, rate, preferences |
| **Reassurance** | "Offer work to your own people before widening the search." | "Keep your availability and professional profile ready." |
| **Never** | Never make the owner sound desperate; never imply locums are interchangeable | Never make the locum sound like a spare part; never hide the rate |

### 2.3 Words to use / words to avoid

| Use | Avoid | Why |
|---|---|---|
| Shift, cover, roster, availability | Gig, gig work, side hustle | Pharmacy work is professional work; "gig" cheapens it and misdescribes a regulated role |
| Locum pharmacist, pharmacist, pharmacy assistant, dispensary technician, intern, student | Temp, casual (as a label for a person), "staffing unit" | People have roles and registrations; labels that erase them break trust |
| Post a shift / Post your availability | List a job / Upload your CV | Posting is the product's mechanism; "CV" belongs to the pile the talent board replaces ("not another pile of CVs") |
| Find a shift / Find talent | Search jobs / Browse candidates | The product's own buttons say "Find a Shift" and "Find Talent" — use the product's words |
| Confirmed, filled, covered | Booked (for a shift that is only applied for) | "Confirmed" is the product's state; "booked" overstates an application |
| Pharmacy workforce platform | Staffing agency, recruitment platform | ChemistTasker is a marketplace, not an agency; the tagline is "PHARMACY WORKFORCE PLATFORM" |
| AHPRA registration / AHPRA status | Licence (for Australian pharmacists) | The product's own component is `AhpraStatus`; use the Australian term |
| Only pay when a shift is successfully filled | Success fee (unexplained), commission | The pricing page's own sentence is clearer than any synonym |
| ChemistTasker (one word, two Ts) | Chemist Tasker, Chemistasker, Chemist Tasker | The name is spelled right in the mark; every other spelling is a different product |
| Owner Subscription, Pay As You Go | Pro plan, Premium, Subscriber Pro (as a customer-facing name) | The pricing page's plan names are "Pay As You Go" and "Owner Subscription"; "Subscriber Pro" appears only as an internal code comment and is not a customer-facing name |
| $30 per locum shift filled, $80 per job | "from $30", "shifts from $30" | The fee is exact; "from" implies a range that does not exist |

### 2.4 Example lines in the brand voice (real copy only, re-arranged, never re-worded)

These lines are built by re-using repo copy verbatim. Each line names its source. Nothing here is newly invented copy; the arrangement is the only new work.

**Owner lines**
- "See the gap. Keep the pharmacy moving." — `persona-data.ts`, Pharmacy Owner heading. Use: owner onboarding, owner dashboard empty state, LinkedIn.
- "Spot the gap. Ask your team. Widen the search." — `persona-data.ts`, Pharmacy Owner steps. Use: owner onboarding stepper, post-shift wizard intro.
- "A clear path from a roster gap to confirmed cover." — `persona-data.ts`, Pharmacy Owner workspace description. Use: owner dashboard header, pitch deck.
- "Post opportunities or explore shifts by location, timing and preferences." — `landing-page.tsx`, feature "The right shift. The right fit." Use: shifts board header.
- "Only pay when a shift is successfully filled." — `PricingPage.tsx`, Pay As You Go description. Use: pricing page, owner emails, pitch deck. Never shorten to "only pay when filled" in a context where "successfully" matters.
- "No fee if shift goes unfilled." — `PricingPage.tsx`. Use: pricing page, owner FAQ.

**Locum / worker lines**
- "Locum shifts. Pharmacy teams. Better together." — `landing-page.tsx`, H1. Use: home page hero, pitch-deck cover (§17.1), onboarding welcome (§14). Do not reuse it as a slogan on other surfaces; it is the hero headline, not a tagline.
- "Find pharmacy work around the life you actually have." — `landing-page.tsx`, public shifts board card. Use: shifts board, locum onboarding, app store copy.
- "Find pharmacy people, not another pile of CVs." — `landing-page.tsx`, public talent board card. Use: talent board, owner-facing talent copy.
- "Keep your next shift within reach." — `persona-data.ts`, Pharmacist heading. Use: pharmacist dashboard, push notification copy.
- "Move from opportunity to invoice." — `persona-data.ts`, Locum Pharmacist heading. Use: locum onboarding, invoice screens.
- "Pharmacy staff use ChemistTasker for free." — `PricingPage.tsx`, pricing header. Use: pricing page, staff onboarding. This is a fact, not a promotion; never attach a time limit to it.

**Both sides, together**
- "Find pharmacy work, discover talent and keep availability, teams and everyday workforce admin connected in one pharmacy-focused platform." — `landing-page.tsx`, hero description. Use: home page, about, pitch deck.
- "Bring your people and your plans together with ChemistTasker." — `landing-page.tsx`, final CTA. Use: final CTA, email sign-off, pitch-deck close.
- "A more connected pharmacy. A better working day." — `landing-page.tsx`, final CTA heading. Use: final CTA only.
- "The people behind every pharmacy. The platform bringing them together." — `landing-page.tsx`, footer. Use: footer, email footers.
- "Made for Australian pharmacies." — `landing-page.tsx`, footer caption. Use: footer, social bios.
- "People. Pharmacy. Possibility." — `landing-page.tsx`, footer bottom. Use: footer only; do not promote it to a headline.

**Tone check (apply before anything ships):** read the line aloud. If it could be said by any staffing company about any industry, rewrite it until only a pharmacy platform could say it. If it promises something the product does not do yet, delete the promise, not the line.

### 2.5 Tone by context (same voice, tone flexes — per-page check addition)

The voice in §2.1 does not change; the tone does, by situation. A builder writing a new surface uses this table, not a guess.

| Context | Tone | Example (real copy or real product fact, arranged) |
|---|---|---|
| Marketing / social | Confident, inviting | "See the gap. Keep the pharmacy moving." |
| Onboarding / product | Plain, step-by-step, one action at a time | "Post a shift." / "Post your availability." |
| Support / help | Patient, specific, no blame | "Check your connection and try again." (§8.12) |
| Error / empty states | Plain words naming the problem, then the next step | "We couldn't load the shifts board." (§8.12) |
| Confirmation / success | Short, factual, what happens next | "Shift posted. Pharmacists can see it now." (§8.6) |

Errors never joke, never blame the reader, and never hide behind a code. Social never shouts, never uses false urgency, and never promises a result the product cannot prove.

---

## 3. Full type system

**Decision status:** DECIDED 1 December 2026 (§20): the faces are **Inter + Outfit** — Outfit for display/headings, Inter for body/text. Figtree was the Set A face in the earlier draft and is superseded. Every size, line height, weight and tracking below is unchanged from the earlier draft; only the family names changed. The scale is the system; the face is now decided.

**Licences (measured, Google Fonts):** Inter (SIL OFL 1.1), Outfit (SIL OFL 1.1). Both are free for commercial use, including in the product, in marketing, and in the Figma library. Verify the OFL text in the guidelines kit before shipping; do not subset a face with a Reserved Font Name. **Reserved Font Name — checked 1 Dec 2026 against the OFL texts in google/fonts (`ofl/inter/OFL.txt`, `ofl/outfit/OFL.txt`): NO Reserved Font Name is declared for either face.** The only "Reserved Font Name" mention in each file is the generic definition in the OFL 1.1 text itself; no font name is specified as reserved. So static instances instantiated from the Inter and Outfit variable fonts may keep the names "Inter" and "Outfit". (Figtree, the earlier draft's face, was checked the same way on 1 Dec 2026 — `ofl/figtree/OFL.txt`, blob `80b12bb3` — also no Reserved Font Name; Figtree is superseded as the face, not as a licensed font.) IBM Plex Mono (proposed mono, §3.1) is SIL OFL 1.1.

**Arabic glyph coverage (measured judgement, check before shipping any Arabic copy):** Inter and Outfit are Latin-script faces. **Neither covers Arabic glyphs.** Any Arabic copy (for example, a social post aimed at Arabic-speaking pharmacists) must use a companion Arabic face, for example IBM Plex Sans Arabic (OFL) or Noto Naskh Arabic (OFL), set alongside. Never substitute it silently. This draft does not pick the Arabic companion; it is a gap to close, not a decision made. Do not set Arabic text in Inter/Outfit and hope the system falls back gracefully. The fallback will be a different face at a different weight and the layout will break.

**Numbers:** all faces in this system set lining figures. Use tabular figures (`font-variant-numeric: tabular-nums`) wherever rates, times, dates or invoice totals appear in a row or a table, so columns do not jitter. Rates are always written as "$30" (no decimals, no "AUD" in product UI — the product is Australian and the pricing page writes "$30").

### 3.1 Web type scale (Next.js public site + Vite dashboard)

| Token | Face / weight | Size / line height | Tracking | Use — set in real copy |
|---|---|---|---|---|
| `display-xl` | Outfit 700 | 56 / 60 | −0.04 em | Home hero H1, one line at a time: "Locum shifts. / Pharmacy teams. / Better together." |
| `display-lg` | Outfit 700 | 44 / 48 | −0.04 em | Page heroes on secondary pages — not the pricing H1, which is `display-xl` at 56 px desktop (see note below) |
| `headline-lg` | Outfit 700 | 32 / 40 | −0.02 em | Section H2: "Jobs and talent should be easy to inspect." |
| `headline-md` | Outfit 700 | 28 / 36 | −0.02 em | Section H2 on narrow pages; dashboard page titles |
| `headline-sm` | Outfit 600 | 24 / 32 | −0.02 em | Card H3: "Find pharmacy work around the life you actually have." |
| `title-lg` | Outfit 600 | 20 / 28 | −0.01 em | Feature card titles: "A calmer calendar." |
| `title-md` | Outfit 600 | 18 / 26 | 0 | Shift card titles, talent card names, dialog titles |
| `title-sm` | Outfit 600 | 16 / 24 | 0 | Table headers, list titles |
| `body-lg` | Inter 400 | 18 / 28 | 0 | Hero description: "Find pharmacy work, discover talent and keep availability, teams and everyday workforce admin connected in one pharmacy-focused platform." |
| `body-md` | Inter 400 | 16 / 24 | 0 | Default body: "Browse opportunities with the details needed to decide whether a shift is worth opening." |
| `body-sm` | Inter 400 | 14 / 20 | 0 | Secondary copy, card supporting text, table cells |
| `label-lg` | Inter 600 | 15 / 20 | 0 | Buttons (medium), form labels |
| `label-xl` | Inter 600 | 16 / 20 | 0 | Buttons (large) |
| `label-md` | Inter 600 | 14 / 20 | 0 | Buttons (small), chips, pills, tab labels |
| `label-sm` | Inter 600 | 13 / 18 | +0.01 em | Eyebrows, overlines: "THE MARKETPLACE, BEFORE YOU SIGN IN" (uppercase, tracked) |
| `caption` | Inter 500 | 12 / 16 | 0 | Helper text, timestamps, footnotes: "Illustrative workflow preview — available tools depend on role and permissions." |
| `mono` | System mono / IBM Plex Mono 400* | 14 / 20 | 0 | Shift times and rates in tables only, e.g. "08:30" — see note below |

**Notes on the web scale (measured against code):**
- The live landing H1 is set by `landing_next` CSS at a size this scale's `display-xl` approximates; the pricing H1 in `PricingPage.tsx` is 2.5 rem (40 px) mobile / 3.5 rem (56 px) desktop. This scale keeps 56 px as the desktop display size and 40 px as the mobile display size. The code and the scale agree at both ends.
- The code's headings use Outfit 600 with letter-spacing −0.04 em (Next `public/theme.ts`: h1 −0.04 em, line-height 1.05) and Inter body. This scale's display tracking is −0.04 em — the code's value, now the decided value (§20, decided 1 Dec 2026). The earlier draft's −0.03 em was the Figtree equivalent and is superseded.
- *`mono`: the code does not use a mono face. IBM Plex Mono is proposed here for shift times and rates in tables only, to keep columns aligned. It is a proposal, not a code fact. If Eslam declines it, use tabular Inter figures instead and delete this row. The tokens CSS carries it as `--ct-font-mono` (proposed, §18); until the proposal is accepted, tables use tabular figures, not this face. IBM Plex Mono is SIL OFL 1.1 (§3 licences). **Approved deviation:** the PDF build of this guide renders inline code in Courier, not IBM Plex Mono, because IBM Plex Mono is not staged in the build environment; the CSS token remains IBM Plex Mono.

**Web scale at small widths:** below 640 px, `display-xl` becomes 40/44, `display-lg` 36/40, `headline-lg` 28/36, `headline-md` 24/32. Body sizes do not shrink. 16 px body is the floor on every screen. Never set body copy below 14 px on web. **640 px is the single responsive breakpoint in this system** — it governs the type scale here, the dialog-to-bottom-sheet switch (§8.5) and the table-to-stacked-cards switch (§8.11). The earlier 768 px figure in §8.11 was corrected to 640 px so the system has one breakpoint, not two.

### 3.2 Mobile type scale (Expo, from `frontend_mobile/constants/tokens.ts` — measured)

The mobile tokens already define a scale. This section adopts it and maps it to the web scale above, so one design decision covers both.

| Mobile token (code) | Face / weight | Size / line height | Tracking | Web equivalent |
|---|---|---|---|---|
| `displayLarge` | Outfit 500 | 36 / 40 | −0.9 (px) | `display-lg` at mobile size |
| `displayMedium` | Outfit 500 | 28 / 32 | −0.7 | `headline-md` |
| `displaySmall` | Outfit 500 | 26 / 30 | −0.65 | `headline-sm` |
| `headlineLarge` | Outfit 500 | 26 / 30 | — | `headline-sm` |
| `headlineMedium` | Outfit 500 | 24 / 28 | — | `headline-sm` |
| Body (Inter 400/500/600) | Inter | 16 / 24 (default), 14 / 20 (secondary) | 0 | `body-md` / `body-sm` |
| Label / button | Inter 600 | 15 / 20 | 0 | `label-lg` |

**Mobile rules (measured from `tokens.ts`):** display face is Outfit Medium/SemiBold, body is Inter Regular/Medium/SemiBold. That is now the decided state (§20, decided 1 Dec 2026): mobile display is Outfit 500/600 and body is Inter, at the sizes in the table above. The sizes do not change. Minimum body size on mobile is 14 px; captions 12 px only for timestamps and helper text, never for anything the user must act on. Touch targets are 48 px Android / 44 px iOS (§14). Type size and target size are separate rules and neither excuses the other.

**Stack pins (inventory, head `1f00f6b4`):** Expo SDK ~58.0.23, React Native 0.88.1, expo-router ~58.0.30, React Native Paper 5.12.3, Reanimated 4.7.1. The mobile theme (`frontend_mobile/constants/theme.ts`) builds on React Native Paper's `MD3LightTheme` — see §4.5 for how the brand tokens map into that theming.

### 3.3 Type rules (both platforms)

1. **One family for display, one for text.** Outfit is display only, Inter is text only, and the two never swap roles. (The earlier draft's one-family Figtree system is superseded, §20 decided 1 Dec 2026.)
2. **Sentence case everywhere.** Headings, buttons, labels, tabs. The only uppercase text in the product is eyebrows/overlines (`label-sm`, tracked, e.g. "LESS JUGGLING. MORE CONNECTION.") and the logo tagline "PHARMACY WORKFORCE PLATFORM". Never set a button or a heading in all caps.
3. **One idea per heading.** Headings name things ("Jobs and talent should be easy to inspect."). Buttons are a verb and an object ("Find a Shift", "Post your availability"). Never a heading that is only an adjective ("Amazing!") and never a button that is only a noun ("Shifts").
4. **Line length:** body copy 45–75 characters per line on web, 35–55 on mobile. If a line runs longer, narrow the column, not the font.
5. **No more than three weights on a screen.** 400 body, 600 labels/titles, 700 display. 500 is allowed for mobile display (Outfit 500, per code) and for captions. 800 appears in code. The Vite pricing page's local MUI theme sets h1 to 800 (`PricingPage.tsx:41`), the Next public theme sets buttons to 800 (`public/theme.ts`), and `shared-ui` has scattered 13 px headings. None of it is part of this system, and it must not spread.
6. **Links are blue text, underlined on hover, never navy bold pretending to be a link.** Link colour is `--ct-blue-text` #0266B3 (5.91:1, §4). In dark mode, links are #7DD3FC or brighter (see §4.5).

---

## 4. Colour system

**Base:** logo-pixel values, as v1. Navy #021F4C, purple #421CAD, magenta #CD06BA, teal #01C2D9, blue #028DE0. DECIDED 1 December 2026 (§21): logo-pixel values are the tokens. The code-token set (#06214A / #5222B8 / #D600C8 / #00BDD2 / #008DDB) is the superseded alternative, kept for the record in §4.2/§4.3 — **do not ship both.** The tokens CSS (§18) carries the same note.

### 4.1 Core tokens (light mode)

| Token | Hex | Role |
|---|---|---|
| `--ct-navy` | #021F4C | Primary. Headings, primary buttons, dark grounds, logo navy |
| `--ct-navy-hover` | #0B2A5B | Primary button hover, dark surface |
| `--ct-navy-active` | #011633 | Primary button pressed |
| `--ct-ink` | #16283F | Body text |
| `--ct-muted` | #475569 | Secondary text |
| `--ct-faint` | #64748B | Tertiary text, placeholder-adjacent labels (4.76:1 — passes body text, see §4.3) |
| `--ct-surface` | #F6F8FA | Page section ground, hover ground |
| `--ct-page` | #F7F9FC | App page background (matches sleek theme / mobile `pageBg`) |
| `--ct-card` | #FFFFFF | Card ground |
| `--ct-border` | #D9E2EC | Decorative card/divider border only — NOT for inputs (§4.3 note) |
| `--ct-border-strong` | #94A3B8 | Hover borders, dividers that must be seen |
| `--ct-border-input` | #64748B | Text-field / select border — the 3:1 input-boundary colour (§4.3 note) |
| `--ct-purple` | #421CAD | Tagline, Rx R, talent-board accent, pharmacist persona accent |
| `--ct-magenta-fill` | #CD06BA | Logo quadrant fill, chips, illustrations — never body text at small sizes without the darkened variant |
| `--ct-magenta-text` | #A8009A | Magenta as text (labels only, never body copy) |
| `--ct-magenta-aa` | #C000B4 | The AA magenta the sleek theme already uses (5.38:1) — the working magenta for text in product UI |
| `--ct-teal-fill` | #01C2D9 | Logo quadrant fill, illustrations — never text |
| `--ct-teal-text` | #007A8A | Teal as text ("available" state) |
| `--ct-blue-fill` | #028DE0 | Logo quadrant fill, Rx x — never body text |
| `--ct-blue-text` | #0266B3 | Links, "booked" state, focus ring |
| `--ct-success` | #0F6B3A | Success text, icons, fills |
| `--ct-success-bg` | #E6F4EA | Success background (tint — text on it verified in this per-page check: success #0F6B3A on #E6F4EA is 5.81:1, passes; still verify the tint itself against the sleek theme's status tokens before shipping) |
| `--ct-danger` | #B42318 | Danger text, error states |
| `--ct-danger-hover` | #8F1B13 | Danger button hover |
| `--ct-danger-bg` | #FDECEA | Error background (tint — danger #B42318 on #FDECEA is 5.75:1, passes; same sleek-theme check still owed) |
| `--ct-warning` | #8A6D00 | Warning text (dark gold, not amber) |
| `--ct-warning-bg` | #FEF6D8 | Warning background (tint — warning #8A6D00 on #FEF6D8 is 4.54:1, passes AA by 0.04; same sleek-theme check still owed, and do not darken the text or lighten the tint without re-computing) |
| `--ct-available-bg` | #E6F7F8 | Available pill background (§8.8) |
| `--ct-white` | #FFFFFF | Pure white — cards and surfaces needing white (page ground is `--ct-page`, not white) |
| `--ct-dark-text-on-navy` | #E6F2FF | Text on navy grounds (14.21:1 on #021F4C) |
| `--ct-selected-bg` | #EAF0F7 | Selected option / active nav ground |
| `--ct-focus` | white inner + #0266B3 outer | Focus ring — DOUBLE ring: 2 px white inner + 3 px #0266B3 outer, contiguous rings with no gap (the white ring sits on the element edge, the blue ring directly on the white — this matches `--ct-focus` in the tokens CSS: `0 0 0 2px #fff, 0 0 0 5px #0266B3`). Visible on white (blue outer, 5.91:1) and on navy (white inner, 16.12:1). A single #0266B3 ring is 2.73:1 on navy and fails; a single #00BDD2 ring is 7.07:1 on navy but 2.28:1 on white and fails there. So no single colour works on both grounds. This deliberately replaces the Next theme's 3 px #00BDD2 outline (`public/theme.ts`, `MuiButton` `&:focus-visible`), which only works on dark grounds. |

**Layout tokens (radius, shadow, scrim)** — the values §8 names in prose, as tokens:

| Token | Value | Role |
|---|---|---|
| `--ct-radius-sm` | 8 px | Small radius (select options) |
| `--ct-radius` | 10 px | Default control radius (web) |
| `--ct-radius-lg` | 12 px | Card radius (web), mobile control radius |
| `--ct-radius-xl` | 16 px | Dialog radius (web) |
| `--ct-radius-card-mobile` | 20 px | Card radius (mobile) |
| `--ct-radius-sheet` | 24 px | Bottom-sheet top radius |
| `--ct-radius-pill` | 999 px | Pills, tabs, chips |
| `--ct-shadow` | `0 1px 2px rgba(2,31,76,.08), 0 4px 16px rgba(2,31,76,.08)` | Default shadow |
| `--ct-shadow-hover` | `0 2px 4px rgba(2,31,76,.10), 0 8px 24px rgba(2,31,76,.12)` | Hover / elevated shadow |
| `--ct-scrim` | `rgba(2,31,76,.5)` | Dialog scrim — navy at 50% opacity |

### 4.2 Persona colours (canonical map — the brand set)

From `shared-core/src/constants/brandIdentity.ts`, re-expressed in logo-pixel values (DECIDED 1 Dec 2026, §21: logo-pixel values. The code-token column is the superseded alternative, kept for the record; the decision changes the hexes, not the mapping):

| Persona | Colour | Hex (logo-pixel, decided) | Hex (code-token, superseded alternative — kept for the record) | Use |
|---|---|---|---|---|
| Owner / admin | Navy | #021F4C | #06214A | Owner and admin accents, owner dashboard chrome |
| Pharmacist | Purple / violet | #421CAD | #5222B8 | Pharmacist accent, talent-board accent |
| Other staff | Magenta | #CD06BA (fill) / #C000B4 (text) | #D600C8 (fill) / #C000B4 (text) | Assistant, technician, intern accents |
| Explorer | Teal / cyan | #01C2D9 (fill) / #007A8A (text) | #00BDD2 (fill) / #007A8A (text) | Intern, student, new-to-pharmacy accents |
| Organization | Blue | #028DE0 (fill) / #0266B3 (text) | #008DDB (fill) / #0266B3 (text) | Organisation accents |

**Discrepancy to close (measured, from the inventory):** `frontend_mobile/constants/tokens.ts` ships a **non-brand persona palette**: owner #4F46E5, pharmacist #0EA5E9, otherStaff #22C55E, explorer #F97316, admin #6366F1. Those five values contradict the canonical map above and must not be presented as the brand set. They are a mobile-local deviation to be replaced when the tokens ship. The same file's gradient (#061B54 → #361E82 → #60146D) is a third set of purples that is likewise not canonical (see §4.5 and §22).

**Persona colour rule:** a persona colour is an accent: a dot, a left border, a chip, a tab underline. It is never the whole screen, never body text (except through its darkened `-text` variant), and never the only signal: every persona-coloured element also carries a label or an icon (§10).

### 4.3 Contrast tables — re-computed for this draft (WCAG 2.2, Python, 1 Dec 2026)

Method: relative luminance per WCAG 2.2, ratio = (lighter + 0.05) / (darker + 0.05). Pass is 4.5:1 for body text, 3:1 for large text (≥24 px, or ≥18.66 px bold) and for UI components. **Every ratio below was re-computed for this draft, and v1's numbers checked out against the new run.** Two corrections to v1's record: (a) `#64748B` on white is 4.76:1. It passes body text and is now the input-border colour; (b) `#AA81E9` on the dark ground #08111F is 6.33:1. It passes as dark-mode text, and its 2.99:1 failure is on white only, where it must never be used.

**Text on white (#FFFFFF)**

| Pair | Ratio | Verdict |
|---|---|---|
| Navy #021F4C on white | 16.12:1 | Pass AAA |
| Ink #16283F on white | 14.90:1 | Pass AAA |
| Purple #421CAD on white | 10.49:1 | Pass AAA |
| White on purple #421CAD | 10.49:1 | Pass AAA |
| Muted #475569 on white | 7.58:1 | Pass AAA |
| Magenta-text #A8009A on white | 6.71:1 | Pass AA |
| White on magenta-text #A8009A | 6.71:1 | Pass AA |
| Success #0F6B3A on white | 6.59:1 | Pass AA |
| Danger #B42318 on white | 6.57:1 | Pass AA |
| Blue-text #0266B3 on white | 5.91:1 | Pass AA |
| Magenta-AA #C000B4 on white | 5.38:1 | Pass AA |
| Teal-text #007A8A on white | 5.06:1 | Pass AA |
| Warning #8A6D00 on white | 4.92:1 | Pass AA |
| Magenta fill #CD06BA on white | 4.85:1 | Pass AA — labels only, never body copy |
| Faint #64748B on white | 4.76:1 | Pass AA |
| Blue fill #028DE0 on white | 3.57:1 | **Fail body text** — fills and large graphics only |
| Teal fill #01C2D9 on white | 2.16:1 | **Fail body text** — fills and large graphics only |

**Code-token set — superseded alternative, kept for the record (§21 decided 1 Dec 2026: logo-pixel values; same method)**

| Pair | Ratio | Verdict |
|---|---|---|
| Code navy #06214A on white | 15.86:1 | Pass AAA |
| Code violet #5222B8 on white | 9.21:1 | Pass AAA |
| White on code violet #5222B8 | 9.21:1 | Pass AAA |
| Code magenta #D600C8 on white | 4.47:1 | **Fail body text by 0.03** — the fact that forces the darkened text variants |
| Code cyan #00BDD2 on white | 2.28:1 | **Fail body text** — fills only |
| Code blue #008DDB on white | 3.60:1 | **Fail body text** — fills only |
| White on code magenta #D600C8 | 4.47:1 | **Fail body text** — white text on a #D600C8 chip fails too |

**Text on surface #F6F8FA**

| Pair | Ratio | Verdict |
|---|---|---|
| Navy #021F4C on #F6F8FA | 15.14:1 | Pass AAA |
| Ink #16283F on #F6F8FA | 14.00:1 | Pass AAA |
| Muted #475569 on #F6F8FA | 7.12:1 | Pass AAA |

**Text on navy #021F4C (dark grounds)**

| Pair | Ratio | Verdict |
|---|---|---|
| White on navy #021F4C | 16.12:1 | Pass AAA |
| #E6F2FF on navy #021F4C | 14.21:1 | Pass AAA |
| #E6F2FF on navy-hover #0B2A5B | 12.37:1 | Pass AAA |

**Non-text contrast (WCAG 1.4.11, 3:1 for UI boundaries), new in v2**

| Pair | Ratio | Verdict |
|---|---|---|
| Input border #64748B on white | 4.76:1 | Pass — this is why `--ct-border-input` exists |
| Border-strong #94A3B8 on white | 2.56:1 | **Fail 3:1** — do not use as the sole boundary of an input or a control |
| Border #D9E2EC on white | 1.31:1 | **Fail 3:1** — decorative card/divider borders only; never an input boundary |
| Focus ring (double: white inner + #0266B3 outer) | 5.91:1 on white; 16.12:1 on navy | Pass both grounds — this is why the ring is double (§4.1). A single #0266B3 ring on navy is 2.73:1 (fail); a single #00BDD2 ring on white is 2.28:1 (fail). |

**Rule that follows:** a text field, select, checkbox or radio whose only boundary is #D9E2EC or #94A3B8 fails WCAG 1.4.11. V1's tokens used #D9E2EC for the select border; v2 corrects this. Inputs use `--ct-border-input` #64748B at rest and `--ct-blue-text` #0266B3 with the 3 px focus ring on focus (§8, §18). Card borders may stay #D9E2EC because a card is not a control.

### 4.4 Colour-blindness (judgement, per the brand-identity skill — simulation not run in this draft)

The four quadrants differ in hue and in lightness (purple darkest, teal lightest), but magenta and purple, and teal and blue, will merge for many red-green colour-blind readers. **Quadrant colour is never the only signal.** Every quadrant use carries a label, an icon, or a word next to it. The tick is a shape, not a colour, and it stays readable in greyscale. Status is never colour alone: success carries a tick icon and the word "Confirmed"/"Done"; danger carries an icon and a message; "available" carries the teal-text colour **and** the word "Available". **Gap to close before shipping:** run a colour-blindness simulation (deuteranopia, protanopia, tritanopia) over the shift-board and talent-board screens and record the result in the Figma file. This draft states the rule; it does not claim the simulation was run.

### 4.5 Dark mode

Dark mode is the sleek theme / mobile dark tokens, unified here (measured from `sleekTheme.tsx` and `frontend_mobile/constants/tokens.ts`):

| Token | Hex | Notes |
|---|---|---|
| `--ct-dark-page` | #08111F | Dark page ground |
| `--ct-dark-surface` | #101A2D | Dark card/surface |
| `--ct-dark-text` | #EAF1FF | Primary dark text — 16.68:1 on #08111F (re-computed) |
| `--ct-dark-muted` | #A9B8D3 | Secondary dark text — 9.44:1 on #08111F (re-computed) |
| `--ct-dark-primary` | #AA81E9 | Dark-mode primary — 6.33:1 on #08111F (re-computed, passes); **2.99:1 on white — never use on light grounds** |
| `--ct-dark-border` | #22304D | Dark border (judgement — verify against sleekTheme before shipping) |

Dark-mode rules: primary buttons stay navy #021F4C with white text on dark grounds, but only where the navy is visibly distinct from the ground. Otherwise use the dark primary #AA81E9 for interactive elements and keep navy for the logo tile. Links in dark mode are #7DD3FC (11.34:1 on #08111F, re-computed WCAG 2.2 for this per-page check — passes AAA) or #AA81E9 (6.33:1), never #0266B3 (too dark on #08111F). **Approved second use of #7DD3FC:** the cover eyebrow of this guide ("BRAND IDENTITY • SET A") on the navy cover — the only place #7DD3FC appears outside dark-mode links. The mobile gradient (#061B54 → #361E82 → #60146D) is **not** the dark-mode ground and must not be used as one. It is a brand band for auth/loading screens only, and its replacement is decided (§22, 1 Dec 2026: replaced by the Set A treatment). **How brand tokens map into React Native Paper 5 / MD3 theming:** `frontend_mobile/constants/theme.ts` builds on Paper's `MD3LightTheme`, so the brand tokens do not replace the MD3 theme — they feed it. Map: `primary` ← violet #421CAD (logo-pixel, DECIDED 1 Dec 2026, §21; the code value #5222B8 is the superseded alternative), `primaryContainer` ← violet tint #EFE9FD, `surface` ← white, `background` ← page #F7F9FC, `onSurface` ← ink #16283F, `onSurfaceVariant` ← muted #475569, `error` ← danger #B42318. Persona colours (§4.2) stay outside the MD3 theme as the app's own `personaPalettes` in `theme.ts`. The dark MD3 theme uses the dark tokens in the table above (`primary` #AA81E9, `background` #08111F, `surface` #101A2D). Now that §21 is decided (1 Dec 2026), the Paper theme takes the logo-pixel values in the mapping above; the code values are the superseded alternative and must not be hard-coded in.

**Dark mode is theme-owned: the tokens CSS carries no dark-mode block.** An earlier CSS draft remapped only `--ct-page` and `--ct-card` under `prefers-color-scheme: dark`, which left dark ink (#16283F) on dark surfaces; that partial block was deleted. The table above is the token reference; the sleek theme / mobile dark tokens apply it.

---

## 5. Logo usage

**The logo is kept. It is not redrawn, not replaced, and no new mark is introduced.** This section references the existing kit. It does not rebuild it.

**Kit:** `~/workspace/chemisttasker-logo-kit/`: see its `README.md` for the full file list. Structure: `01-lockup-primary/` (full lockup: bottle + Chemist / TaskeRx), `02-symbol/` (bottle only), `03-favicon-app/` (favicon, app icon, splash), `04-social-print/` (profile squares, OG 1200×630), plus `contact-sheet.png`.

**What the mark is (measured, v1 §1, confirmed against the kit README):** official-logo.png 1491×1055, navy pill bottle, four quadrants (magenta #CD06BA, purple #421CAD, teal #01C2D9, blue #028DE0), white tick, wordmark "Chemist / TaskeRx" (purple R, blue x dropping below baseline), tagline "PHARMACY WORKFORCE PLATFORM". The kit removes the tagline from the working lockups. Nothing else redrawn. PNG masters are exact-pixel crops; SVGs are a clean vector redraw of the same mark for scaling. Use the PNG when exactness matters most.

### 5.1 Which variant, where

| Variant | File (kit) | Use |
|---|---|---|
| Colour, transparent | `*-transparent-*.png` / `*.svg` | Default. On white or very light backgrounds only |
| Colour, on white | `*-on-white-*.png` | When the background is unknown (Word, email, PDFs) |
| Reversed, transparent | `*-reversed-transparent-*.png` / `*.svg` | White bottle outline + white wordmark, quadrants kept. On navy #021F4C or dark backgrounds only. Never on white |
| Reversed, on navy | `*-on-navy-*.png` | Same, with the navy baked in |
| One-colour navy | `*-one-colour-navy-*` | Single-colour printing, fax, embroidery, stamps, watermarks. Tick is a knockout (transparent) |
| One-colour white | `*-one-colour-white-*` | Same, for dark backgrounds. Tick is a knockout |
| Simplified | `*-simplified-*.png` / `favicon.svg` | Navy bottle + white tick only, quadrants dropped. Favicon and anything under 32 px |

**16 px and 32 px rule (measured against the kit):** at 16 px the four quadrants clog and the tick turns to mush. Use the simplified symbol only. At 32 px the tagline is unreadable. Use the symbol or the lockup without tagline. The kit's `favicon.ico` (16/32/48, simplified) + `favicon.svg` are the favicon; do **not** use the colour 16 px. `favicon-colour-*.png` is supplied only for 32 px+ tabs that can show it.

### 5.2 Clear space and minimum sizes

- **Clear space:** one cap height on all sides. Do not crowd the logo. The cap height is the height of the navy bottle cap in the lockup at whatever size it is set.
- **Lockup minimum:** 120 px wide. Below that, use the symbol only.
- **Symbol minimum:** 32 px. Picks: mobile nav 48–64 px, in-app 128–256 px, large/print 512–1024 px.
- **Web header pick:** 400 or 600 px wide; retina/print 1200 or 2400 px. Print master is `chemisttasker-lockup-transparent-2400.png` (2400×1004).
- **App icon:** `app-icon-1024-navy.png` (1024×1024, reversed symbol on navy). iOS `apple-touch-icon-180.png`. Android `android-chrome-192.png` / `android-chrome-512.png`, maskable `app-icon-maskable-512.png`. Splash `splash-1242x2688-navy.png`.
- **Social:** profile `profile-square-1024-navy.png` (square, navy). Link preview `og-1200x630-white.png` / `og-1200x630-navy.png`.

### 5.3 Don'ts (the mark's misuses — add one illustrated misuse per rule in the Figma kit)

1. Do not stretch, squash, or re-proportion the lockup or the symbol.
2. Do not recolour the quadrants, the R, or the x. The R is purple #421CAD; the x is blue #028DE0 and drops below the baseline. Do not straighten the x. Do not recolour the x navy to match the rest of the wordmark.
3. Do not put the colour lockup on a busy photo without a white or navy tile behind it.
4. Do not use the navy-tick calculator variant (`calculator-wordmark.png`) as a second logo. It is retired. The live landing currently uses it (`landing-page.tsx` Logo component). Replacing that usage with the kit lockup is an implementation task, not a brand decision, and it is still open.
5. Do not add a drop shadow, an outline, a gradient, or a background shape to the mark.
6. Do not write the name as "Chemist Tasker" with a space in the wordmark. The product name is ChemistTasker, two Ts, one word in the mark.
7. Do not use the ChatGPT-generated favicon (`frontend_web/index.html` → `images/ChatGPT Image Jan 18, 2026, 08_14_43 PM.png`). It is retired. Replace it with `favicon.ico` / `favicon.svg` from the kit.
8. Do not set the lockup smaller than 120 px wide, and do not set the colour symbol at 16 px.
9. Do not place the reversed lockup on white or on a light photo. Reversed means navy or dark only.

### 5.4 Logo in product UI

- **Web header:** kit lockup, transparent, 400 px master scaled to the header's height (the live landing's `.logo` crop hack, `width:174px;height:64px;overflow:hidden` with the image shifted up/left, exists because the PNG has baked-in white margins. The tight-crop kit SVG removes the need for that hack. Delete the hack when the kit lockup ships).
- **Mobile:** symbol only in nav and loading states (`BrandLoader` currently uses `splash-logo.png`, not the official logo. Replace with the kit symbol/splash when the tokens ship.). Auth screens use the lockup on white.
- **Emails and decks:** colour lockup on white. Never the reversed lockup in an email body (email clients and dark-mode inversion make it unreliable).

---

## 6. Icon system

**Source of truth (measured from the inventory):** the code uses **lucide-react** (^0.577.0) on web as the primary set, **lucide-react-native** (^1.67.0) on mobile, plus `@mui/icons-material`, `@iconify/react` and `react-icons` on web and `@expo/vector-icons` / `expo-symbols` on mobile. There is no single icon font and no Figma-ready icon library in the repo. Icons are code imports, not SVG files (except the two store badges). **This system standardises on Lucide.** Lucide is ISC-licensed (checked 1 Dec 2026, `lucide-icons/lucide` LICENSE), free for commercial use.

### 6.1 Rules

- **One set:** Lucide everywhere: web (`lucide-react`), mobile (`lucide-react-native`). MUI icons and `react-icons` are legacy; do not introduce new uses. When a needed icon does not exist in Lucide, draw one custom icon in the Lucide style (see §6.3). Do not import a second set for it.
- **Style:** Lucide outline, 24×24 viewBox, 2 px stroke, round line caps and joins. Never fill a Lucide outline icon, never change its stroke to 1.5 px or 3 px to "match" something else.
- **Sizes:** 16 px (inline, in buttons and labels), 20 px (default UI, navigation, list rows), 24 px (feature icons, section headers), 32 px (empty states, feature highlights). Icon size always matches the text it sits with: a 16 px icon with 14 px label text, a 20 px icon with 16 px body text.
- **Colour:** icons inherit the text colour of their context by default. Accent icons use the persona or state colour of their section (e.g. pharmacist features use purple #421CAD, "available" uses teal-text #007A8A, success uses #0F6B3A). An icon is never the only carrier of a state. It always sits with a label (§10).
- **Skill icons:** `SkillGlyph.tsx` maps skills to Lucide icons (e.g. PillBottle, Syringe, Stethoscope, Bandage, CalendarClock, BriefcaseMedical) with brand tones violet/cyan/magenta/blue. Keep that mapping; do not re-assign a skill to a different icon without a product reason.

### 6.2 Icons already in use (from `landing-page.tsx` — the set to keep)

ArrowRight, ArrowUpRight, CalendarDays, Check, CheckCheck, Clock3, Building2, Users, MessageCircle, FileText, GraduationCap, Smartphone, ShieldCheck, Plus, BriefcaseBusiness, Bell. These sixteen are the verified landing-page set. New marketing surfaces should draw from them first.

### 6.3 Custom icons (where Lucide is not enough)

Custom icons are needed only where the product has a concept Lucide does not draw: the bottle symbol itself (logo, not an icon. Never redraw it as an icon), and any future skill glyph that has no Lucide match. Rules for a custom icon: 24×24 grid, 2 px stroke, round caps/joins, same visual weight as Lucide at 20 px, tested at 16 px and 32 px before shipping. A custom icon goes through the same review as a logo change.

### 6.4 Do's and don'ts

- Do: use the same icon for the same action everywhere (Search is always the same magnifier; Close is always the same X).
- Do: give every icon button an accessible label (`aria-label="Close"`, never an icon alone with no name).
- Don't: mix filled and outline icons on one screen. Don't: use emoji as icons. Don't: use an icon as a bullet and as a button on the same screen. Don't: colour an icon bright blue #028DE0 or teal #01C2D9 at 16 px. At that size the fills fail contrast and the shape is what carries the meaning, so use the darkened text variant or navy.

**Figma:** `Icon/16`, `Icon/20`, `Icon/24`, `Icon/32`: one component per size with a Lucide instance swap. Name instances after the Lucide name (e.g. `Icon/CalendarDays`).

---

## 7. Imagery and photography direction

**Rule first: do not invent photo shoots that do not exist.** This section says what to use from the code, what the code already shows, and what must be created. Each is labelled.

### 7.1 What exists in the code (measured)

Four pharmacist portrait photographs, in both `frontend_web/public/assets/` and `frontend_web/landing_next/public/assets/`:
- `pharmacist-david.jpg` (253,834 bytes), `pharmacist-mina.jpg` (302,063 bytes), `pharmacist-priya.jpg` (277,725 bytes), `pharmacist-rahul.jpg` (330,198 bytes).
- The landing hero uses Priya (main, "Pharmacy professional in a bright community pharmacy") and David (small, "Pharmacist in a community pharmacy"). The community section uses Mina and Rahul ("Pharmacy team member", "Pharmacy professional"). A team portrait exists at `/assets/personas/pharmacy-team.png` (confirmed present at head `1f00f6b4` by directory listing; not individually viewed in the assets register, so also PLACEHOLDER until viewed and verified).
- **Mina and Rahul are NOT usable as-is** (assets register §2.7): Mina's coat carries a "Care Pharmacy" logo and a name badge reading "Mina Joseph / Pharmacist"; Rahul's shirt carries a "Wellness Pharmacy" logo and is grey, not a white coat. Use them only after the logos/badge are retouched out; otherwise exclude them from v2. David and Priya are clean. **Provenance/licence for all four is unverified** (assets §5 item 1). Mark every use **PLACEHOLDER — verify before shipping**, never caption them as real ChemistTasker pharmacists, and never attach names, rates or quotes to them.
- Persona images exist per role in `/assets/personas/` (directory listing at head `1f00f6b4` confirms these filenames exist: `pharmacy-owner.webp`, `pharmacist-photo.jpg`, `locum-pharmacist-photo.jpg`, `pharmacy-assistant-photo.jpg`, `dispensary-technician-photo.jpg`, `intern-photo.jpg`, `pharmacy-student-photo.jpg`, `junior-staff.png`, `retail-manager.webp`, plus `pharmacy-team.png`). Only five were individually viewed in the assets register (§2.3: locum pharmacist, pharmacist, intern, dispensary technician, junior staff); the other five are listed, not viewed, so their content is not verified here. These are the persona-card images in `persona-data.ts`. They are studio portraits in a baked-in white card frame (assets register §2.3). Use them as cards, not as avatars. Their provenance is likewise unverified, so they are also marked **PLACEHOLDER — verify before shipping** (§7.6 item 1).

### 7.2 What to show

- **Real pharmacists at work, in a bright community pharmacy.** The hero's Priya photograph is the reference: bright, natural light, the person looking at the camera or at their work. The caption on the hero photo is "People at the heart of pharmacy." That sentence is the imagery brief in one line.
- **The team together, not the individual alone,** wherever the message is about connection (community section, hubs, "Good teams stay in the loop."). The team portrait is the reference; the Mina/Rahul pairing is usable only after retouch (§7.1).
- **The work, not the building.** Hands counting, a roster on a screen, a handover at the counter. Show the task, not the shopfront. The landing's calendar demo ("The day ahead", Monday 7 September, Opening checklist 08:30, Team handover 10:00, Stock review 14:00) shows the kind of real product UI that should appear in screenshots.
- **Real product UI in every screenshot.** Screenshots are the product as it ships: the shift board, the talent board, the roster, the invoice screen. Never a generic dashboard mock, never a drawn wireframe passed off as the product.

### 7.3 What never to show

- Never a stock photograph passed off as a ChemistTasker pharmacist, team, or pharmacy. A stand-in is labelled as a stand-in in the working files and replaced before shipping; it is never shown to Eslam as if it were the product.
- Never a pharmacist in a hospital, a lab coat in a laboratory, or a white-coat portrait against a grey studio background. The product is community pharmacy, and the imagery must say so.
- Never a photo of a person with a visible name badge, a real patient's prescription, or any identifiable patient information. Never a photo taken inside a pharmacy without that pharmacy's permission.
- Never the logo on a busy photo without a white or navy tile (§5.3).
- Never a drawn illustration of a pharmacist as a substitute for a photograph on a marketing surface. Illustration is for diagrams and empty states, not for people.

### 7.4 Image treatment

- **Photographs:** full colour, natural white balance, no heavy filter, no duotone, no gradient overlay that changes skin tones. A navy gradient scrim (navy #021F4C at 40–60% opacity, bottom only) is allowed on hero images where white headline text sits over the photo, and only there.
- **Crop:** 4:3 or 3:2 for cards, 16:9 for heroes. Faces are never cropped at the forehead or chin. The subject's eyes sit on the upper third.
- **Corners:** photographs in cards use the card radius (12 px web, 20 px mobile). Full-bleed hero photographs are square-cornered.
- **Alt text:** every photograph carries real alt text naming what it shows ("Pharmacy professional in a bright community pharmacy"), never "image" or the file name. Decorative images get empty alt (`alt=""`).

### 7.5 Patterns and textures

- **The quadrant pattern:** the four logo quadrant colours may be used as a flat pattern: four squares, or four vertical bands, as a section divider, a loading shimmer, or an email header band. The pattern is always flat colour, never gradient, and always accompanied by the wordmark or a heading nearby so it is not mistaken for decoration from another brand.
- **No other pattern.** No dots, no waves, no mesh gradients, no "medical cross" pattern. The bottle's four quadrants are the only brand pattern.
- **Backgrounds:** white, surface #F6F8FA, page #F7F9FC, or navy #021F4C. No photographic background behind body copy. No gradient background on a marketing page except the auth/loading brand band (§4.5). That band's replacement is decided (§22, 1 Dec 2026: replaced by the Set A treatment).

### 7.6 What must be created (not yet in the code — flagged, not invented)

1. **A real pharmacist portrait set** for the talent board and persona cards, replacing any persona image that is a stock or placeholder image. Until each persona image is verified as a real, permissioned photograph, the Figma library must mark it "PLACEHOLDER — verify before shipping".
2. **An onboarding photograph** for the welcome screen (web + Expo): one pharmacist, bright pharmacy, landscape 16:9. Not yet in the code.
3. **Social templates** (§15) need one hero photograph each: reuse Priya/David (Mina/Rahul only after retouch, §7.1). Do not commission new photography for a social template until the portrait set (item 1) is settled.

---

## 8. Components (extended beyond v1)

V1 §9 specified buttons, dropdown/select, scroll and progress. Those four are kept here, extended where they were thin (notably the input-border contrast fix from §4.3), and eleven more are added (§8.2–§8.13 and §8.15). **Every component is specified for web and for Expo where they differ.** Figma names are given in `Code` form.

**What exists in code (measured, from the inventory):** no generic `Input` / `Select` / `Dropdown` / `Modal` / `Card` component exists by those names. The closest equivalents are web `components/ui/` (SectionCard, ConfirmDialog, Pill, SegmentTabs, PageHeader) and mobile `components/ui/` (Button, TextField, BottomSheet, ConfirmDialog, SectionCard, Pill, SegmentTabs, Skeleton). Dropdowns/selects are MUI `Select` / native pickers used inline, not a shared component. The Figma dropdown in §8.2 is therefore defined from scratch against the MUI/mobile patterns, and the code should follow Figma, not the other way round.

**Shared rules for all components:** one radius scale (web: sm 8 / md 10 / lg 12 / xl 16 (dialogs) / pill 999; mobile: card 20 / control 12 / sheet 24 / pill 999, §8.4); one shadow (`0 1px 2px rgba(2,31,76,.08), 0 4px 16px rgba(2,31,76,.08)`) plus a hover shadow (`0 2px 4px rgba(2,31,76,.10), 0 8px 24px rgba(2,31,76,.12)`); one focus ring (double ring: 2 px white inner + 3 px #0266B3 outer, contiguous, no gap — §4.1); one disabled treatment (background #D9E2EC, text #64748B, `cursor: not-allowed`, no hover); sentence case everywhere; no component ships without its empty, loading and error state (§8.12).

### 8.1 Buttons — `Button/Primary`, `Button/Secondary`, `Button/Ghost`, `Button/Danger`, `Button/Success`

Kept from v1, with two additions: the destructive-secondary variant and the icon-button rule.

| Variant | Fill | Text | Border | Use |
|---|---|---|---|---|
| Primary | Navy #021F4C | White | None | One per screen. Verb + object: "Find a Shift", "Post your availability" |
| Secondary | White | Navy #021F4C | 1.5 px navy | The second action: "Find Talent" next to "Find a Shift" |
| Ghost | Transparent | Navy #021F4C | None | Tertiary actions, "Cancel", in-card actions |
| Danger | #B42318 | White | None | Delete, cancel a confirmed shift (with a ConfirmDialog, §8.5) |
| Danger secondary | White | #B42318 | 1.5 px #B42318 | Destructive action that is not the screen's primary |
| Success | #0F6B3A | White | None | Confirmations that complete a flow ("Confirm shift") — use sparingly; most confirmations are Primary |
| Disabled | #D9E2EC | #64748B | None | Never clickable, never a link styled as disabled |

Sizes: L 48 px / M 40 px (default) / S 32 px. Padding: L 0 20 px, M 0 16 px, S 0 12 px. Font: label-lg 15 px/600 (M), label-xl 16 px/600 (L), label-md 14 px/600 (S). Radius 10 px web, 12 px mobile (control radius). Gap between icon and label 8 px; icon 16 px (S) or 20 px (M/L). Full width on phones. Minimum touch target 44 px on mobile web, 48 px Android / 44 px iOS in Expo (§14). S 32 px is a desktop-only size; on a phone it grows to a 44 px hit area (§10.3).

States: hover = navy-hover #0B2A5B (primary), surface #F6F8FA (secondary), #EAF0F7 (ghost); pressed = navy-active #011633; focus = double ring (2 px white inner + 3 px #0266B3 outer, contiguous, no gap, §4.1), no outline removal without replacement. Loading = white spinner + the verb in present continuous ("Posting…"), button stays disabled, no second click. **One primary per screen.** If two actions look equally important, one of them is secondary. Decide which; do not make both primary.

**Icon button** (`Button/Icon`): 40×40 px visible, hit area 44 px on mobile web and 48 px Android / 44 px iOS in Expo (§10.3), ghost by default, icon 20 px, accessible label required. Used for Close, Search, Filter, More. Never an icon button without a label. The label is what a screen reader announces.

**Web vs Expo:** web buttons are MUI `MuiButton` (borderRadius 12, minHeight 44 in Next `public/theme.ts`) restyled to this spec; Expo buttons are `components/ui/Button.tsx`. The two must look identical at the same size. Verify side by side in Figma; do not trust the theme defaults.

### 8.2 Forms — `Form/TextField`, `Form/Select`, `Form/TextArea`, `Form/Checkbox`, `Form/Radio`, `Form/DatePicker`, `Form/Stepper`

**Text field** (`Form/TextField`, mobile `components/ui/TextField.tsx`): label above the field, 14 px/600 ink; field height 48 px web, 48 px mobile; padding 0 14 px; font body-md 16 px; background white; border 1.5 px `--ct-border-input` #64748B (4.76:1, the §4.3 fix. V1's #D9E2EC border failed 3:1 as a control boundary); radius 10 px web / 12 px mobile; placeholder text #64748B (never the label. The label is always visible above the field); focus = border #0266B3 + the double focus ring (§4.1); error = border #B42318 + error message below in 13 px #B42318 with an icon; disabled = background #F6F8FA, text #64748B. Helper text 12 px muted below the field. Required fields carry "(required)" in the label or an asterisk with a legend. Never a red asterisk alone with no explanation.

**Select / dropdown** (`Form/Select`, mobile = BottomSheet, §8.5): label above, 48 px closed, options 44 px, list max-height 240 px scrolling inside. Selected option: background #EAF0F7 + navy text + tick on the right. Hover: #F6F8FA. Keyboard: up/down to move, Enter to select, Esc to close. Error: #B42318 border + message, as text field. Searchable for pharmacies and suburbs (type to filter, no separate search button). Multi-select becomes chips (§8.8) under the field. **Mobile: a select never opens as a desktop dropdown. It opens as a bottom sheet** (`components/ui/BottomSheet.tsx`) with a drag handle, a title, and options at 48 px touch height. Web: the list opens below the field, aligned left, same width as the field.

**Text area:** same as text field, min-height 96 px, resizable vertically only, character count (if any) in 12 px muted at the bottom right.

**Checkbox / radio:** 20×20 px box / 20 px circle, border 1.5 px #64748B, checked = navy fill + white tick (checkbox) or navy dot (radio), focus = the double focus ring (§4.1). Label 16 px to the right, 8 px gap, the whole row clickable. Groups have a group label above and 12 px spacing between options.

**Date/time picker:** text-field styling; the calendar popover uses the same card, border and radius as a select list; today is outlined in navy, selected day is navy fill + white text; times are a list, not a free-text field, wherever the product offers fixed shift times. **Mobile: the picker opens the native date/time picker or a bottom sheet (§8.5), never a desktop-style calendar popover**. The code's picker behaviour was not traced, so confirm against code at build time (see verification log).

**Form layout and errors:** forms are a single column on mobile; labels stay above fields at every width; related fields (e.g. date + time) sit side by side only above 640 px. A form submitted with errors moves focus to the first errored field and announces it (the field carries `aria-describedby` to its error message; a summary, where one is shown, uses `role="alert"`). Error text is never colour alone. It always carries an icon and the words (§10.1).

**Post-shift wizard stepper:** the shared `PostShiftForm.tsx` steps are Details → Pay → Skills → Timetable → Visibility. The stepper shows all five, with the current step named ("Step 2 of 5 — Pay"). See §8.10 for the stepper component.

### 8.3 Cards — `Card/Shift`, `Card/Talent`, `Card/Section`, `Card/Feature`

**Section card** (`Card/Section`, web `SectionCard`, mobile `SectionCard`): white ground, 1 px #D9E2EC border (decorative, allowed here, §4.3), radius 12 px web / 20 px mobile, padding 20 px web / 16 px mobile, shadow only on hover or when elevated. The base card has no shadow; the border does the work. Header: title-md 18 px/600 + optional action link on the right. Never more than two boxes deep. A card inside a card inside a card is a layout error. **Selected card** (e.g. a chosen shift in a list): 2 px navy border + #EAF0F7 ground (CSS: `.ct-card--selected`, §18). **Pressed card:** translateY 0, shadow removed.

**Shift card** (`Card/Shift`): the shifts-board unit. Top row: role + persona dot (owner navy, pharmacist purple — §4.2) + date/time in mono or tabular figures. Middle: pharmacy name (title-md), suburb, shift type (e.g. "Locum shift", "Part-time job", the product's own words from pricing: "Locum Shift", "Part/Full Time Job"). Bottom row: rate (title-md, tabular) + button ("View shift" — the card action on web and Expo alike; "Apply" lives on the shift detail page, not on the card, §15). Status pill (§8.8) top-right: Available (teal-text), Confirmed (navy), Filled (muted), Cancelled (danger). The whole card is not a link. The button is the action; the card title is a link to the detail page.

**Talent card** (`Card/Talent`): the talent-board unit. Avatar left (`Avatar/Initials`, §8.9), name (title-md), role + AHPRA status line ("AHPRA verified" with a ShieldCheck icon, the product's `VerificationBadges` / `AhpraStatus` components), availability line ("Available Sat–Sun", an example of the format; always show the post's real availability, never invent one), skills as chips (§8.8), button "View profile". The talent card's accent is purple #421CAD. The talent board is purple so the two boards are easy to tell apart at a glance (v1 §4, Set A).

**Feature card** (`Card/Feature`): the landing feature grid. Icon box 48×48 px, radius 12 px, tinted ground in the feature's quadrant colour. The tints are the measured sleek-theme tints where they exist — purple #EFE7FF (sleek primary 100), magenta #FDE7F5 (sleek secondary light) — and `#EAF0F7` (`--ct-selected-bg`) for navy; teal and blue have no measured tint token in this draft, so their icon boxes use surface #F6F8FA with the icon in the darkened text variant (teal-text #007A8A / blue-text #0266B3). Do not invent a teal or blue tint hex; add one only after a contrast check. Title-lg 20 px/600 ("A calmer calendar."), body-sm 14 px. One card per feature, no card taller than two lines of body copy.

### 8.4 Navigation — `Nav/SideNav`, `Nav/TopBar`, `Nav/ShellTabBar`, `Nav/Breadcrumbs`

**Web side nav** (`DashboardSideNav.tsx`, 24,916 bytes): white ground, 240 px wide. (Judgement: the sleek theme's page is #F7F9FC with white surfaces; a full-navy side nav is a Set C move, not Set A.) section labels in label-sm uppercase muted, items 40 px, icon 20 px + label 15 px/500, active item = #EAF0F7 ground + navy text + 3 px navy left bar, hover = #F6F8FA. Collapsed on narrow screens to icons only (64 px). The logo at the top of the side nav is the kit symbol at 32 px, not the full lockup. The items themselves are per-role: the nav is built from the role's navigation config (`buildSidebarGroups` in `DashboardSideNav.tsx` groups items under section headers and puts Logout in the footer), so the exact item list differs by role — read the role's navigation config at build time rather than copying one role's list onto another.

**Web top bar** (`DashboardTopShell.tsx`, `TopBarActions.tsx`): white, 64 px, sticky, 1 px #D9E2EC bottom border. Left: page title (headline-sm) or breadcrumbs. Right: search (where the screen has one), notifications bell with a count badge, avatar (§8.9) opening the account menu. The public header (`PublicHeader`) is the same bar with the kit lockup left and "Find a Shift / Find Talent / Pricing" links + Login / Sign Up buttons right. **Public header on phones (≤640 px, judgement):** lockup left, a single "Sign up" button + hamburger menu right; the three nav links move into the menu. The header never wraps to two rows.

**Mobile shell tab bar** (`ShellTabBar.tsx`, measured; tab lists read from the role layouts at head `1f00f6b4`): 5 tabs maximum; bar height 60 px (68 px when the centre hero tab is present), plus the bottom safe-area inset. The bar owns the inset and content padding accounts for it, so the bar never covers content. **The five tabs, in order, by persona** (More is always appended last by `PersonaShell.tsx`): Owner — Home, Shifts, **Post shift (centre hero)**, Chat, More (`frontend_mobile/app/owner/_layout.tsx`); Admin — Home, Shifts, **Post shift (centre hero)**, Chat, More, with Shifts and Post shift shown only when the admin can manage roster (`frontend_mobile/app/admin/_layout.tsx`); Organisation — Home, Shifts, **Pharmacies (centre hero)**, Chat, More, with Shifts shown only when the organisation can roster and Pharmacies only when it can manage pharmacies (`frontend_mobile/app/organization/_layout.tsx`); Worker (pharmacist / other staff) — Home, Shifts, Invoices or Roster (tab 3 — Invoices where the worker's landing is invoices, Roster otherwise; see `workerTab3` in `roles/shared/dashboard/workerHomeLogic`), Chat, More — **no hero tab** (`frontend_mobile/components/shell/useWorkerShell.ts`); Explorer — Home, Shifts, **Talent** (tab 3), Chat, More — **no hero tab**, its own layout that does not use `useWorkerShell` (`frontend_mobile/app/explorer/_layout.tsx`). The hero renders as the raised circle only when there are five tabs and the middle tab is the hero; when capability guards drop tabs, the hero renders as a plain tab (`ShellTabBar.tsx`: `hasHero = tabs.length === 5 && Boolean(tabs[2]?.hero)`). Regular tabs: Lucide icon 22 px (stroke 1.75 inactive / 2 active) inside a 56×30 px pill, label 11.5 px Inter Medium below it; active tab = violet-tint pill (code `tone.violet.bg` #EFE9FD) + accent-strong icon and label in semibold; inactive label = `textSecondary` (code #3D4766). Centre hero tab: a raised 56 px navy circle with a 26 px white icon and a 2 px surface ring, label semibold. Set A mapping (judgement): active pill tint #EFE9FD with purple #421CAD icon/label; inactive label muted #475569; hero circle navy #021F4C. Badge counts on tabs follow §8.8 (danger #B42318 for notification counts) — proposed, not a code fact: no badge element was seen in `ShellTabBar.tsx`, so confirm whether tab badges exist in the product before building them in Figma.

**Breadcrumbs:** label-md 14 px, muted, separator " / ", current page in ink (not a link). Only where the user is more than two levels deep. Never on the public home page.

### 8.5 Modals / dialogs — `Modal/Dialog`, `Modal/BottomSheet`, `Modal/Confirm`

**Dialog** (`Modal/Dialog`, web `ConfirmDialog`, mobile `ConfirmDialog`): centred, max-width 480 px (560 px for forms), white, radius 16 px web / 24 px top radius for sheets, shadow, 24 px padding. Title title-md 18 px/600, body body-md 16 px, actions right-aligned: Ghost "Cancel" + Primary or Danger confirm. Focus moves into the dialog on open, is trapped while open, and returns to the element that opened it on close (§10.2); Esc closes; scrim-click closes too, and closing never performs the action. The scrim is navy at 50% opacity (`rgba(2,31,76,.5)`); the dialog never opens without a title. Every dialog has a visible Close (X) icon button, 40 px, top-right, with an accessible label. **Below 640 px on web, a dialog becomes a bottom sheet** (24 px top radius, drag handle, actions pinned at the bottom). Never a centred 480 px box on a phone. Destructive confirms name the thing being deleted/cancelled ("Cancel this confirmed shift?") and state the consequence ("The pharmacist will be notified. A cancellation penalty may apply. See Fair Cancellation Policies.") The penalty itself is real pricing-page copy: cancellation penalties apply to shifts already filled and confirmed (§8.13).

**Bottom sheet** (mobile, `BottomSheet.tsx`): the mobile form of every dialog and every select. Slides from the bottom, 24 px top radius, drag handle 32×4 px centred, title + close (X) at the top, content scrolls inside, actions pinned at the bottom. Never a centred dialog on a phone.

**Confirm dialog** (`Modal/Confirm`): the destructive subset. Title in danger #B42318 only when the action is destructive; otherwise navy. Always two buttons, never one. A confirm dialog without a visible Cancel is a trap.

### 8.6 Toast / snackbar — `Toast/Success`, `Toast/Error`, `Toast/Info`

One toast at a time, bottom centre on web (fixed, 24 px above the viewport bottom, max-width 480 px, above the dialog scrim), top on mobile below the header (full width with 16 px side margins). Auto-dismiss 5 s for success/info, persistent until dismissed for errors. A new toast replaces the old one; a toast never covers the primary button. On short screens it sits above the bottom action bar. Toasts are announced via `aria-live="polite"` (§10.4). Structure: 16 px icon + one sentence + optional action link ("View shift", "Undo"). Colours: success = white card with a 3 px #0F6B3A left bar + success icon; error = white card with a 3 px #B42318 left bar + error icon; info = white card with a 3 px #0266B3 left bar. **Never colour alone**. The icon and the words carry the meaning. Toast copy is a complete sentence in the brand voice: "Shift posted. Pharmacists can see it now." (arrangement of real product facts: posting makes a shift visible on the board). Never "Success!" alone.

### 8.7 Tabs — `Tabs/Segment`, `Tabs/Underline`

**Segment tabs** (`Tabs/Segment`, web + mobile `SegmentTabs`): a pill container (#F6F8FA ground, radius 999 px), segments 40 px, label-md 14 px/600, active segment = white ground + navy text + shadow, inactive = muted text. Used where the choice is a filter, not a page (e.g. Shifts: All / Available / Confirmed). **Underline tabs** (`Tabs/Underline`): for page-level sections (e.g. a pharmacy profile: Overview / Roster / Team). Labels 15 px/600, active = navy text + 2 px navy underline, inactive = muted, hover = ink. Both kinds are real buttons with `aria-selected`; arrow keys move between them. Both kinds scroll horizontally when they overflow a 390 px screen; labels never shrink below 14 px and never wrap mid-word.

### 8.8 Badges / pills — `Badge/Status`, `Badge/Count`, `Pill/Chip`

**Status pills** (`Badge/Status`, web `Pill`): height 24 px, padding 0 10 px, radius 999 px, label-sm 12 px/600, icon 12 px where the status needs one. Colours (text-safe variants only): Available — teal-text #007A8A on #E6F7F8 tint; Confirmed — navy #021F4C on #EAF0F7; Filled/Completed — muted #475569 on #F6F8FA; Cancelled — danger #B42318 on #FDECEA; Verified (AHPRA) — success #0F6B3A on #E6F4EA with a ShieldCheck icon; Recommended — white on magenta-AA #C000B4 (5.38:1, §4.3) — this is the pricing page's "RECOMMENDED" badge, and it must use #C000B4, not brand magenta #D600C8 (4.47:1, fails white text). **Never white text on #D600C8 or #CD06BA at pill size without checking. #CD06BA passes at 4.85:1, #D600C8 fails at 4.47:1. The two magentas are not interchangeable.**

**Count badges:** 20×20 px minimum, radius 999 px, white text on danger #B42318 (notifications) or navy (general counts), label 12 px/700. Counts above 99 show "99+". Never a count badge without a number. A bare dot means "something happened" and nothing else, and it is not used.

**Chips** (multi-select, skills): height 32 px, padding 0 12 px, radius 999 px, white ground, 1.5 px #D9E2EC border, label-md 14 px/500 ink, with a removable X (16 px) where the chip is a filter. Selected chip = #EAF0F7 ground + navy text + navy border. Chips are real `<button>` elements with `aria-pressed` for their selected state. The pressed state matches the visible label, never a clickable `<div>`.

### 8.9 Avatars — `Avatar/Initials`, `Avatar/Photo`

**Initials avatar** (`Avatar/Initials`, web + mobile `InitialsAvatar.tsx`): the default avatar everywhere. Circle, initials in title-md 18 px/700 white on the persona colour (owner navy #021F4C, pharmacist purple #421CAD, other staff magenta. White on #CD06BA is 4.85:1, passes. Explorer teal fill takes **navy** text, not white, because white on #01C2D9 is 2.16:1. Organisation blue: white text on blue-text #0266B3 at 5.91:1 — this is the pick (white on the blue fill #028DE0 is 3.57:1 and fails, so the fill is never the avatar ground for organisations). Sizes: 24 / 32 / 40 / 56 / 80 px. Two initials maximum: first + last of one person's name. Never an initial for a pharmacy. Pharmacies get the bottle symbol, not letters.

**Photo avatar** (`Avatar/Photo`): the portrait photo where one exists (the clean portraits David and Priya, §7.1 — PLACEHOLDER until provenance is verified), same sizes, same circle, 2 px white ring where it sits on a coloured ground. Mina/Rahul are excluded as photo avatars unless retouched (§7.1). If no photo exists, fall back to `Avatar/Initials`. Never a grey silhouette, never a stock face.

### 8.10 Progress — `Progress/Bar`, `Progress/Steps`, `Progress/Ring` (kept from v1, extended)

Kept from v1 §9: linear bar 8 px navy on #E6EAF2 with a % label; steps (proposed stepper, not traced to a stepper component in code — v1 §9 is the only source, and `OwnerOnboarding.tsx` at head `1f00f6b4` contains no step list: Profile → AHPRA → Availability → Done for onboarding; Find → Apply → Confirm → Worked for a shift). Completed navy + white tick, current navy outline, upcoming grey; circular ring 64 px for a single number. Always show % or "Step 2 of 4", never colour alone. A spinner alone never over 3 s. Show a bar + text. **AHPRA is role-dependent, not universal:** `OwnerOnboarding.tsx` shows the AHPRA section only when the role is pharmacist or an AHPRA number is already present (`showAhpra = data.role === 'PHARMACIST' || Boolean(data.ahpra_number)`), so an owner who is not a pharmacist has no AHPRA step. Do not show an AHPRA step on the owner flow. Confirm the real step lists against the onboarding code at build time before Figma treats either sequence as the product's flow.

**Extensions in v2:** the post-shift wizard stepper (Details → Pay → Skills → Timetable → Visibility, from `PostShiftForm.tsx`) uses the same steps component with five steps and a "Step 2 of 5 — Pay" label; the onboarding stepper on mobile is `ProgressStepper.tsx` with the same states at 32 px dots; the ring's centre number is title-md 18 px/700 navy; progress bars in tables (e.g. profile completeness) are 6 px, not 8 px, and always carry a text label next to them ("Profile 75% complete").

### 8.11 Tables — `Table/Default`

Web tables only (mobile uses lists, not tables). Header row: label-sm 13 px/600 uppercase muted, 12 px padding, 1 px #D9E2EC bottom border; on long tables the header row is sticky within its card so it never scrolls away from its rows (CSS: `.ct-table thead th { position: sticky; top: 0; }`, §18; the sticky rule does not apply below 640 px, where the table is a stacked list and the header is hidden). Rows: 56 px, body-sm 14 px, 1 px #EAF0F7 row separators, hover #F6F8FA. Numbers right-aligned, tabular figures. Status in a pill (§8.8), never coloured text alone. Row actions: ghost icon buttons, right-aligned. Empty table: the empty state (§8.12). Never a single row saying "No data". Sortable columns carry an arrow icon and `aria-sort`. Pagination: 20 per page (the boards' rule, v1 §9 — v1 is the only source found; no per-page value was traced in the board code at head `1f00f6b4`, so confirm 20/page against `PublicShiftsPage.tsx` / `TalentBoard` at build time before Figma treats it as the product's rule). Numbered pages, not infinite scroll, with "Showing 1–20 of [n]" in caption text. **Below 640 px a table becomes a stacked list** (one card per row, label + value pairs, §8.3; each cell carries a `data-label` attribute naming its column, shown via `::before` — see the tokens CSS). Never a horizontally scrolling table (judgement).

### 8.12 Empty, loading and error states — `State/Empty`, `State/Loading`, `State/Error`

**Empty** (`State/Empty`): centred, symbol or illustration at 64 px (board empty states use the kit symbol at 128 px on surface #F6F8FA, assets register §3.5), headline-sm "No shifts yet." (or the screen's equivalent. The words name the thing that is empty), one sentence of body-sm explaining what to do next, one primary button ("Post a shift" / "Post your availability"). The empty state for the shifts board on first use: "No shifts yet. Post a shift and pharmacists can see it now." The talent board equivalent: "No talent posts yet. Post your availability and pharmacies can find you." These are arrangements of real product facts, not invented copy. **Filter-no-results is a different state from an empty board:** when filters return nothing on a board that has posts, the headline is "No shifts match yet" with a "Clear filters" action instead of a post button — the board is not empty, the filter is. Do not use the first-use copy for a filtered-out board, or the empty-board copy for a filtered one.

**Loading** (`State/Loading`): skeleton screens (`Skeleton.tsx` on mobile) that match the layout being loaded. A shift card skeleton is a shift card shape, not a spinner. A spinner alone is allowed only for actions under 3 s (button loading, §8.1). Never a spinner as a page.

**Error** (`State/Error`, web `RouteErrorState.tsx`): headline-sm naming the problem in plain words ("We couldn't load the shifts board."), one sentence saying what happened and what to do ("Check your connection and try again."), a primary "Try again" button and a ghost "Go home" link. Error text is #B42318 only for the headline; the body is ink. Never a raw error code as the headline; the code (if needed for support) goes in caption text below.

### 8.13 Scroll — kept from v1

Vertical scrollbar 8 px, thumb #94A3B8 on #EAF0F7 track. Horizontal shift-card row with snap, fade edge, arrows desktop / swipe mobile. Header + filter bar sticky; back-to-top after 600 px. Boards use pagination (20/page). Smooth scroll only for anchors; respect `prefers-reduced-motion` (§9).

### 8.14 Component inventory vs code (measured)

| Figma component | Code equivalent | Status |
|---|---|---|
| `Button/Primary` etc. | Web MUI `MuiButton`; mobile `components/ui/Button.tsx` | Exists — restyle to this spec |
| `Form/TextField` | Mobile `components/ui/TextField.tsx`; web MUI `TextField` inline | Mobile exists; web is inline — define once in Figma |
| `Form/Select` | None (MUI `Select` / native pickers inline) | **Define from scratch** |
| `Card/Section` | Web + mobile `SectionCard` | Exists |
| `Modal/Dialog` | Web + mobile `ConfirmDialog` | Exists |
| `Modal/BottomSheet` | Mobile `BottomSheet.tsx` | Mobile exists; web has no equivalent (web uses dialogs) |
| `Tabs/Segment` | Web + mobile `SegmentTabs` | Exists |
| `Badge/Status` | Web + mobile `Pill` | Exists |
| `Avatar/Initials` | Web + mobile `InitialsAvatar` | Exists |
| `Progress/Steps` | Mobile `ProgressStepper.tsx` | Mobile exists; web is inline |
| `Table/Default` | None generic (MUI tables inline) | **Define from scratch** |
| `Toast/*` | None found by those names | **Define from scratch** |
| `State/Empty`, `State/Loading`, `State/Error` | Web `RouteErrorState`, `DashboardContentState`; mobile `ContentState`, `Skeleton` | Partial — define the set once in Figma |
| `Chat/List`, `Chat/Composer`, `Chat/Bubble` | Web `sidebar/chat/ChatPage.tsx` + `MessageComposer.tsx`, `MessageBubble.tsx`, `NewChatModal.tsx`; mobile `roles/shared/chat/` | Exists — spec in §8.15 |
| `Calendar/Month` | Web `sidebar/PharmacyCalendarPage.tsx` (+ `calendarViews.tsx`); mobile `roles/shared/calendar/` | Exists — spec in §8.15 |
| `Invoice/List`, `Invoice/Detail` | Web `sidebar/Invoices/InvoiceManagePage.tsx`, `InvoiceGeneratePage.tsx`, `InvoiceDetailPage.tsx`; mobile `roles/shared/invoices/` | Exists — spec in §8.15 |

### 8.15 Chat, calendar, invoice — specified here (they were in the §19.1 shared list with no §8 spec)

**Chat** (`Chat/List`, `Chat/Composer`, `Chat/Bubble`): list rows 64 px: avatar 40 px (`Avatar/Initials` or `Avatar/Photo`, §8.9), name title-md, preview body-sm muted truncated to one line, time caption, unread count badge (§8.8). Composer: 48 px field + send button: a 44 px navy circle with a white Send icon (Lucide), disabled until text is present. Bubbles: max-width 75%, radius 16 px with a 4 px corner on the tail side; own messages = navy #021F4C ground, white text; others = white ground, 1 px #D9E2EC border, ink text. Timestamps 12 px muted below each bubble group; date dividers label-sm muted, centred; "typing…" is three dots, never text alone. Web vs Expo: same spec; on Expo the composer sits above the keyboard with the bottom safe-area inset.

**Calendar** (`Calendar/Month`): month grid, day cells minimum 40 px (44 px touch target on mobile, §10.3); today = 2 px navy outline; selected day = navy fill + white text; event days carry a 6 px dot in the persona colour of the event's owner plus a count. Never colour alone: the day's events are listed below the grid with their labels. Week starts Monday (Australian convention, judgement). **Roster colours are a separate system** (`shared-core/src/constants/colors.ts`, `ROSTER_COLORS`, a Material UI palette, not brand tokens) and must not be restyled as brand colours or confused with the persona map (§4.2).

**Invoice** (`Invoice/List`, `Invoice/Detail`): list rows 56 px like tables (§8.11): invoice number, pharmacy, total right-aligned in tabular figures, status pill (§8.8), due date. Detail: header with invoice number title-lg + total headline-md tabular navy + status pill; line items in a table (§8.11); actions: primary "Mark as paid" or "Send" + ghost "Download PDF" (action labels as proposed — confirm the exact button wording against `InvoiceDetailPage.tsx` at build time). Amounts are always tabular figures, always with the dollar sign, never "AUD" in product UI (§3).

---

## 9. Motion

**Principle (taste-skill + impeccable):** motion answers the user, it never performs for them. A button steps on hover and presses on click; a card lifts 2 px on hover; a photo zooms 1.02–1.03 inside its frame. Nothing fades in on scroll. Nothing moves because the page scrolled. The hero enters once on load.

### 9.1 Durations and easing

| Token | Duration | Easing | Use |
|---|---|---|---|
| `--ct-motion-instant` | 100 ms | `ease-out` | Press states, checkbox ticks, tab switches |
| `--ct-motion-fast` | 150 ms | `ease-out` | Button hover, link underline draw, chip select, icon colour |
| `--ct-motion-base` | 200 ms | `ease-out` | Card lift, dialog open, bottom-sheet slide, toast in |
| `--ct-motion-slow` | 300 ms | `ease-out` | Progress bar fill, stepper advance, page transitions |
| `--ct-motion-spin` | 800 ms | `linear` (infinite) | Loading spinner only |

**Easing:** `ease-out` everywhere except the spinner. No bounce, no spring, no overshoot. A pharmacy platform does not bounce. Framer Motion (installed in the Vite app, v12) and Reanimated (mobile, v4.7.1) both support these curves; the token values above are the spec, the library is the implementation.

### 9.2 What animates

- Buttons: background steps on hover (150 ms), scale 0.98 on press (100 ms). Cards: translateY −2 px + shadow on hover (200 ms). Photos in cards: scale 1.02–1.03 inside their frame on hover (200 ms). Links: underline draws left to right (150 ms). Dialogs and bottom sheets: fade + translateY 8 px in (200 ms). Toasts: slide + fade in (200 ms), out (150 ms). Progress bars: width animates (300 ms). The staff-persona rail on the landing auto-advances every 7.5 s (measured from `landing-page.tsx`, the existing behaviour, kept) and pauses on hover and under reduced motion. Tabs: the active indicator slides (200 ms).

### 9.3 What never animates

- Never a card, row or tile that fades in on scroll. Never parallax on text. Never scroll-jacking. Never random blinking. Never a looping animation longer than 5 s without a pause control. Never a carousel that auto-advances without a pause button. The persona rail's 7.5 s auto-advance is the one existing behaviour, and it is not exempt: it pauses on hover and under reduced motion, and the Figma build must add a visible pause control for it (keyboard-reachable, not hover-only — hover alone is not a pause control for keyboard or touch users). Never a gradient animation. Never text that types itself out. Never a loading spinner as a page (§8.12).

### 9.4 Reduced motion

Under `prefers-reduced-motion: reduce`: everything rests. All transitions and animations become `none` (or instant), smooth scrolling becomes `auto`, the persona rail stops auto-advancing, and nothing stays hidden waiting for an animation that will never run. The landing page already reads `prefers-reduced-motion` in `landing-page.tsx` (measured). Extend that pattern to every surface. Test: turn reduced motion on, load every screen, and confirm that every piece of content is visible without interaction.

---

## 10. Accessibility in practice

This section is the working rules, not a statement of intent. Every rule names its check.

### 10.1 Contrast — the 4.5:1 rule

- **Body text: 4.5:1 minimum, everywhere, both modes.** The tables in §4.3 are the authority. If a colour pair is not in §4.3, compute it before using it. Do not estimate.
- **Large text (≥24 px, or ≥18.66 px bold): 3:1 minimum.** The only place this matters in practice is the magenta fill #CD06BA at display sizes and white on #D600C8. Both are still avoided for text. The large-text allowance is not a reason to use them.
- **UI components and focus indicators: 3:1 minimum.** Input borders use #64748B (4.76:1, §4.3). Focus rings use #0266B3 (5.91:1). Do not ship a control whose only boundary is #D9E2EC (1.31:1) or #94A3B8 (2.56:1).
- **Colour is never the only signal** (§4.4). Status, persona, availability and validation all carry an icon, a word, or both.

### 10.2 Focus states

- Visible focus everywhere: double ring, 2 px white inner + 3 px #0266B3 outer, contiguous, no gap (§4.1), on every interactive element. Never `outline: none` without a replacement ring. The focus ring must be visible on navy, on white, and on surface grounds. Test all three. (This replaces the Next theme's single 3 px #00BDD2 outline, `public/theme.ts`, which is 7.07:1 on navy but 2.28:1 on white and fails there.)
- Focus order follows the visual order. Dialogs trap focus; closing a dialog returns focus to the element that opened it. Skip links are first in the tab order ("Skip to main content". The landing already has a `skipTarget="main"`, measured).

### 10.3 Touch targets

- **Android 48 px, iOS 44 px** (measured from `frontend_mobile/constants/tokens.ts`: touch min 48 Android / 44 iOS). Web mobile: 44 px minimum. Adjacent targets are at least 8 px apart. A 32 px small button on web is a desktop size. On a phone it grows to 44 px (§8.1).
- Targets are measured by their hit area, not their visible size. An icon button with a 20 px icon has a 40 px visible size on web (44 px hit area on mobile web) and a 48 px Android / 44 px iOS hit area in Expo.

### 10.4 Screen-reader notes

- Every image has alt text (§7.4) or empty alt if decorative. Every icon button has an accessible name. Every form field has a visible label (never placeholder-only). Headings run one level at a time (h1 → h2 → h3, no skipped levels). Tabs, dialogs, selects and steppers use their ARIA patterns (`aria-selected`, `aria-expanded`, `aria-current="step"`, `role="dialog"`). Status changes that matter (a shift confirmed, a form error, a toast) are announced via a live region. The persona detail on the landing already uses `aria-live="polite"` (measured), which is the pattern to follow. The tick in the logo is decorative (`aria-hidden`). It is not announced.

### 10.5 Other checks before shipping

- Keyboard: every action reachable and operable by keyboard alone, including the select (§8.2), the tabs (§8.7), and the dialog (§8.5). No `tabindex` above 0.
- Zoom: the layout holds at 200% zoom without horizontal scrolling or overlapping text.
- Language: `lang="en"` on the page (the product is English-first); any Arabic string carries `lang="ar"` and `dir="rtl"` on its element.
- Colour-blindness simulation: run it on the two boards before shipping (§4.4) and file the result.

---

# PART TWO — USING THE BRAND

## 11. Real usage templates — how to read this section

Each template in §§12–17 is a **written spec**: headline, body copy, image direction, layout. Every line of copy is real repo copy or a real product fact; where a fact is needed that the repo does not supply, the slot is marked `[FILL: …]`. No template invents a testimonial, a statistic, a suburb, a rate, or a person's words.

**Template rules (all templates):** Set A palette and Inter + Outfit (decided §20, 1 Dec 2026); logo per §5; one primary action; sentence case; the product name spelled ChemistTasker; no emoji in product copy; no stock photo passed off as a real pharmacist (§7.3).

## 12. Social templates

### 12.1 LinkedIn post

- **Audience:** pharmacy owners, managers, organisation leads.
- **Image direction:** post hero photograph: **CREATE** per assets register §3.1. No landscape people-led pharmacy photo exists in the repo or kit. Interim: `marketplace-hero.png` cropped to 1200×627 (assets §2.5). Do not stretch a square portrait (Priya/David, 1024×1024) into a 1200×627 landscape. The crop would cut the face at the forehead or chin (§7.4). Profile avatar: kit `profile-square-1024-navy.png`; link preview: `og-1200x630-white.png` (assets §2.1/§2.2).
- **Headline (image or first line):** "See the gap. Keep the pharmacy moving."
- **Body copy (real copy only):** "ChemistTasker brings together pharmacy owners, pharmacists, pharmacy assistants, technicians, other staff and organisations. Each role has a workspace suited to its needs. Post a shift, or find talent. Find pharmacy work, discover talent and keep availability, teams and everyday workforce admin connected in one pharmacy-focused platform. Only pay when a shift is successfully filled. No fee if shift goes unfilled."
- **Call to action:** "Find a Shift" / "Find Talent". Link to `/shifts/public-board` and `/talent/public-board`.
- **Layout:** single image 1200×627, headline as the post's first line, body 50–70 words (the supplied body copy is 60 words — the earlier 80–120 range did not match the copy and is corrected here), one link (LinkedIn renders a single link-preview card; a second URL would show only as a bare link in the post text, so put only the post's one destination in the link field), no hashtags in the first draft (hashtags are a distribution decision for Eslam. This draft does not invent them.).
- **Figma:** `Template/LinkedIn-Post`.

### 12.2 Instagram post

- **Audience:** pharmacists and pharmacy staff, including locums.
- **Image direction:** David or Priya portrait, square 1080×1080 (1024×1024 originals), bright pharmacy, person at work, or a persona photo at 1080×1350 (4:5, assets §2.3). Logo symbol (not lockup) small in a corner on a white tile. Mina/Rahul excluded unless retouched (§7.1).
- **Headline (image):** "Keep your next shift within reach."
- **Body copy (real copy only):** "Find pharmacy work around the life you actually have. Browse shifts by place and timing. Keep your availability and professional profile ready. Pharmacy staff use ChemistTasker for free."
- **Call to action:** "Find a Shift". Link in bio to `/shifts/public-board`.
- **Layout:** square image, headline on the image in headline-lg white on a navy scrim (bottom only, §7.4), body in the caption, one link.
- **Figma:** `Template/Instagram-Post`.

### 12.3 Facebook post

- **Audience:** pharmacy owners and community. The broadest audience, so the broadest message.
- **Image direction:** team portrait (`pharmacy-team.png`) or a David/Priya pairing, 1200×630; lockup on white tile. Mina + Rahul excluded unless retouched (§7.1). The default link-preview image is the kit `og-1200x630-white.png` (lockup on white, assets §2.2); use the team portrait cropped to 1200×630 only where a people-led post image is wanted.
- **Headline:** "Find pharmacy people, not another pile of CVs."
- **Body copy (real copy only):** "Find pharmacy work, discover talent and keep availability, teams and everyday workforce admin connected in one pharmacy-focused platform. Bring your people and your plans together with ChemistTasker. Made for Australian pharmacies."
- **Call to action:** "Explore your workspace". Link to `/`.
- **Layout:** 1200×630 image, headline as the post's first line, body 25–40 words (the supplied body copy is 31 words — the earlier 60–100 range did not match the copy and is corrected here).
- **Figma:** `Template/Facebook-Post`.

### 12.4 TikTok concept

- **Concept (not a script):** a 15–30 second vertical video, one pharmacist, one real shift, one real phone. The pharmacist opens ChemistTasker, finds a shift that fits their day, and the video ends on the confirmed shift screen. No voiceover claim the product cannot prove; on-screen text uses only real copy: "Find pharmacy work around the life you actually have." → "Keep your next shift within reach." → "Move from opportunity to invoice."
- **Image direction:** real phone screen recording of the actual app (not a mock), real pharmacist (not an actor in a costume), bright community pharmacy, natural light. Captions on screen in Inter/Outfit system type (TikTok's own caption styling is the platform's, not the brand's. The brand controls the words, not the platform chrome).
- **What it must not do:** no "day in the life" that invents a shift, no real listing data in the concept. On-screen text is template copy only (assets §3.4: "Saturday shift, 9–5" style), never a real rate, pharmacy name, or person's name. A real rate appears only in a shipped video showing a real listing with permission, never in the concept. No testimonial from a person who is not a real user, no trending audio that contradicts the brand voice (§2).
- **Figma:** `Template/TikTok-Concept`: a storyboard spec (5 frames, per assets register §3.4: empty bench → phone post → locum arrives → handover → end card), not a video file.

## 13. Marketing email template

- **Subject (real copy):** "See the gap. Keep the pharmacy moving."
- **Preheader:** "Find pharmacy work, discover talent and keep availability, teams and everyday workforce admin connected in one pharmacy-focused platform."
- **Layout:** 600 px wide, white ground, kit lockup (colour on white, 240 px wide. The assets register's "600 px wide" in §2.4 is the email width, not the lockup size.) centred at the top, one hero image (`marketplace-hero.png` cropped to 1200×600, shown at 600×300, assets §2.5), headline headline-lg navy, body body-md ink, one primary button ("Find a Shift" or "Find Talent", one per email), footer with the lockup small, "The people behind every pharmacy. The platform bringing them together." and "Made for Australian pharmacies." plus Privacy policy / Terms of service links. Do not use a square portrait (Priya) as the 600×300 hero. The 2:1 crop would cut the face (§7.4).
- **Body copy (real copy only, owner version):** "Bring staffing, rosters and shift cover into one view, whether you run one pharmacy or several. Spot the gap. Ask your team. Widen the search. Only pay when a shift is successfully filled. Pay As You Go: $0/month, $30 per locum shift, $80 per part/full time job. No fee if shift goes unfilled. Owner Subscription: $30/month, 50% off all your shift fulfillment fees ($15 locum / $40 part/full time)."
- **Body copy (locum version):** "Find pharmacy work around the life you actually have. Browse shifts by place and timing. Keep your availability and professional profile ready. Pharmacy staff use ChemistTasker for free."
- **Rules:** one primary button; pricing stated exactly as on the pricing page (including the $15/$40 subscription figures from `PricingPage.tsx`); no image-only email (all copy as live text); alt text on every image; the reversed lockup is never used in email (§5.4). Every marketing email carries a working unsubscribe link and the sender name (ChemistTasker) in the footer — use the sending platform's unsubscribe merge tag; do not invent a postal address or a sender address here.
- **Figma:** `Template/Email-Marketing`.

## 14. Onboarding screen (web + Expo)

- **Web (Vite `/onboarding/owner`, `/onboarding/pharmacist`, `/onboarding/otherstaff`, `/onboarding/explorer`):** left panel navy #021F4C with the reversed kit lockup and the line "Locum shifts. Pharmacy teams. Better together." (white, headline-lg); right panel white with the stepper (§8.10). Steps are the proposed stepper in §8.10, not a traced code flow: the AHPRA step applies only where the role requires it (pharmacist; see §8.10 — `OwnerOnboarding.tsx` shows AHPRA only for role PHARMACIST or an existing AHPRA number), so the owner flow has no AHPRA step. The AHPRA step, where it applies, carries the `AhpraStatus` component and the words "Keep your availability and professional profile ready."
- **Expo (roles `<role>/onboarding`):** same content, stacked: lockup on white at the top (no navy panel. A phone screen is too narrow for a split.), stepper as `ProgressStepper.tsx` with 32 px dots, primary button full width ("Continue"), ghost "Back". Touch targets 48 px Android / 44 px iOS (§10.3).
- **Copy (real copy only):** step titles from the product (Profile, AHPRA, Availability, Done); helper text from `persona-data.ts` benefits, e.g. owner: "See open roster gaps alongside your team and pharmacy context."; pharmacist: "Browse shifts by place and timing."; assistant: "Check where and when you are rostered."; intern: "Discover pharmacy opportunities as you gain experience."
- **Welcome-screen photograph:** CREATE (§7.6 item 2: one pharmacist, bright pharmacy, landscape 16:9); until it is shot, the welcome screen uses the kit lockup on white with no photograph. Do not substitute a portrait or a stock photo. Role cards use the persona photos (assets register §2.3), marked PLACEHOLDER — verify before shipping.
- **Empty/first-run state:** "See what ChemistTasker adds to your working day." (landing H2) as the welcome headline.
- **Figma:** `Template/Onboarding-Web`, `Template/Onboarding-Mobile`.

## 15. Shift board screen (web + Expo)

- **Web (`/shifts/public-board`, Next; `/dashboard/<role>/shifts`, Vite):** header: headline-md "Find pharmacy work around the life you actually have." + filter row (Location, Date, Role, the landing's own filter labels) as `Form/Select` components; board: `Card/Shift` in a list, 20 per page (v1 §9 only — confirm against board code at build time, §8.11), pagination below; sticky header + filter bar (§8.13). Accent: navy headers with a coloured dot in the persona colour of the shift's role (§4.2 — the dot marks the role, not a shift type; no role-to-shift-type colour map exists).
- **Expo (`roles/shared/shifts/`, `app/shifts/public-board.tsx`):** same content as a vertical card list, filter as a bottom sheet (§8.5), cards full width, one action per card ("View shift" — the card action everywhere; "Apply" lives on the shift detail page, not on the card, so web and Expo use the same card label).
- **Card copy (real copy only):** role, pharmacy name `[FILL: pharmacy name from a real listing]`, suburb `[FILL]`, date/time `[FILL]`, rate `[FILL: rate from a real listing]`, shift type ("Locum Shift" / "Part/Full Time Job"), status pill (§8.8). No invented listings. Figma frames use `[FILL]` slots until a real listing is pasted in.
- **Empty state:** "No shifts yet. Post a shift and pharmacists can see it now." (§8.12), with a primary "Post a shift" button for owners, and "Post your availability" for workers. Empty-state graphic: kit symbol at 128 px on surface #F6F8FA (assets §3.5).
- **No header photograph:** no real pharmacy-interior wide shot exists (assets §5 item 5). The board header is type + filters only until the §3.5 photo is shot.
- **Figma:** `Template/ShiftBoard-Web`, `Template/ShiftBoard-Mobile`.

## 16. Talent board screen (web + Expo)

- **Web (`/talent/public-board`, Next; `/dashboard/<role>/interests`, Vite, `TalentBoard.tsx`):** header: headline-md "Find pharmacy people, not another pile of CVs." + filter row (Profession, Location, Availability, the landing's own filter labels); board: `Card/Talent` in a list, 20 per page (v1 §9 only — confirm against board code at build time, §8.11). Accent: **purple #421CAD** (§8.3, v1 §4).
- **Expo (`roles/shared/talent-board/`, `app/explore/talent-board.tsx`):** same content as a vertical card list; filter as a bottom sheet.
- **Card copy (real copy only):** name `[FILL: real talent post]`, role, AHPRA status ("AHPRA verified" with ShieldCheck where the product verifies it. Never claim verification the product has not done.), availability `[FILL]`, skills as chips (from `SkillGlyph` / `WorkerSkills`), button "View profile".
- **Card portraits:** the five persona photos (assets §2.3) + David/Priya; Mina/Rahul only after retouch (§7.1). Every portrait is marked PLACEHOLDER — verify before shipping (provenance unverified, assets §5 item 1); never caption a portrait as a real ChemistTasker user.
- **Empty state:** "No talent posts yet. Post your availability and pharmacies can find you." (§8.12).
- **Figma:** `Template/TalentBoard-Web`, `Template/TalentBoard-Mobile`.

## 17. Pitch-deck templates

### 17.1 Cover slide

- **Layout:** navy #021F4C full ground, kit reversed lockup centred (600 px wide), tagline "PHARMACY WORKFORCE PLATFORM" in tracked capitals below the lockup, headline (white, display-lg): "Locum shifts. Pharmacy teams. Better together." Footer line (white, 14 px): "ChemistTasker — Pharmacy Workforce Platform. Made for Australian pharmacies." No other text, no photograph, no quadrant pattern on the cover. The lockup is the cover. The tagline here is separate typeset text, not a tagline lockup file — do not use `official-logo.png` or any tagline lockup for the cover (§5: the kit removes the tagline from the working lockups). **Cover-photo variant (CREATE, assets §3.6: pharmacist at the counter, left third clean navy) is the alternative if Eslam wants a people-led cover; the default cover is lockup-only as specified above.**
- **Figma:** `Template/Pitch-Cover`.

### 17.2 Content slide (one slide, the model for all content slides)

- **Content slide (the example):** "Both sides post first." The positioning sentence, set as the slide title.
- **Layout:** white ground, navy title (headline-lg) top-left, one supporting line (body-lg): "Pharmacy owners post shifts. Locum pharmacists and pharmacy staff post availability. Nobody waits for the other side." An arrangement of the §1 story, in the brand voice. Below: two panels side by side. Left panel (navy left border, "Post a shift" + the shifts-board line "Find pharmacy work around the life you actually have."). Right panel (purple left border, "Post your availability" + the talent-board line "Find pharmacy people, not another pile of CVs."). Footer: slide number + "ChemistTasker" in muted 12 px.
- **Rules for all content slides:** one idea per slide; title names the idea; no slide carries more than 40 words of body copy, where "body copy" means the supporting line only — the title, the quoted board lines in the panels, the footer, and the slide number are not counted (the §17.2 example's supporting line is 17 words; with its title and panel quotes the slide carries more than 40 words in total, which is allowed under this counting rule). Pricing slides state pricing exactly as on the pricing page ("Pay As You Go: $0/month, $30 per locum shift filled, $80 per job, no fee if unfilled. Owner Subscription: $30/month, 50% off fees, $15/$40. Pharmacy staff use ChemistTasker for free."); no invented statistics, no invented testimonials, no invented market size. A number on a slide must name its source on the slide (for pricing numbers, the source line reads "Source: PricingPage.tsx"). Optional supporting image (assets row 14): `marketplace-hero.png` or a persona photo (PLACEHOLDER until verified); no new photo needed.
- **Figma:** `Template/Pitch-Content`.

---

## 18. Tokens — what ships with this draft

The full token set ships as the companion file `chemisttasker-brand-tokens.css` (v2 tokens — the canonical file; the `-v2-draft.css` copy is the same file kept for history, use the canonical name everywhere). It extends v1's CSS with: the §4.1 token table (including `--ct-border-input`, `--ct-page`, `--ct-magenta-aa`, dark-mode tokens, persona tokens), the §3 type scale as CSS custom properties (including the proposed `--ct-font-mono`, §3.1), the §9 motion tokens, and the new components from §8 that have CSS in this draft (forms, cards, modals, toast, tabs, badges, avatars, tables, states). **Not in the CSS:** navigation (§8.4), chat, calendar and invoice (§8.15) — those are specified in this document only, and Figma is their build spec; do not assume a CSS class exists for them. V1's `.ct-btn`, `.ct-select`, `.ct-scroll`, `.ct-progress` and `.ct-steps` are carried forward, with the documented v2 additions in §8.1/§9 and the select/input border fix (§4.3).

**Naming:** `--ct-*` for colour and layout, `--ct-font-*` for type, `--ct-motion-*` for motion, `.ct-*` for components. Figma variables use the same names (e.g. `ct-navy`, `ct-magenta-aa`, `display-xl`) so a developer can map Figma → CSS by name.

## 19. Figma-ready — how to build the library from this document

This document is written so the Figma library build (`figma-generate-library`) can use it directly, without re-interpreting it.

### 19.1 File structure (two files, per the code inventory)

- **File A — Public:** Next.js surface only: home, pricing, public shift board, public talent board, marketplace, hubs/blog/news, learning, calculator, contact, auth (login/register/OTP), legal. Uses the public theme. Restyle the code's radius 16/22 to this document's radius scale. The code values are recorded here, not adopted.
- **File B — Dashboard + Mobile:** Vite dashboard per role (owner/org/admin/pharmacist/other-staff/explorer) plus the Expo screens. Uses the sleek theme / mobile `tokens.ts` (page bg #F7F9FC, radius card 20 mobile / 12 web).
- **Shared components** are built once and reused across both files: Button, TextField, BottomSheet/Dialog, SectionCard, Pill/Chip, SegmentTabs, PageHeader, SkillGlyph, VerificationBadges, Post Shift wizard (5 steps: Details → Pay → Skills → Timetable → Visibility), Shift card, Talent card, Chat (list + composer + bubble, §8.15), Calendar (§8.15), Invoice (list/new/detail, §8.15), Progress stepper. `Form/Stepper` (§8.2) and `Progress/Steps` (§8.10) are one component, not two: the wizard stepper and the onboarding stepper are the same steps component used in two places, with different step labels.
- **No duplicate public pages.** Login/register/pricing/public boards/terms/privacy exist in both routers in code. Figma builds one public set (Next) and one dashboard set (Vite), not two copies of each.

### 19.2 Pages and frames (build order)

1. `00 — Cover` (this document's §17.1 as the file cover)
2. `01 — Tokens` (colour, type, spacing, radius, shadow, motion: every token in §4.1, §3, §9 as Figma variables)
3. `02 — Logo` (kit lockup, symbol, reversed, one-colour, simplified, clear space, minimum sizes, don'ts, §5)
4. `03 — Type` (the §3 scale set in Inter + Outfit in real copy, web + mobile)
5. `04 — Colour` (§4 tables, contrast pairs, persona swatches, dark mode)
6. `05 — Icons` (§6, Lucide set at 16/20/24/32)
7. `06 — Components` (§8, all fourteen groups: §8.1–§8.13 and §8.15. §8.14 is the inventory table, not a group. Web + Expo variants where they differ)
8. `07 — Templates` (§§12–17: social, email, onboarding, boards, pitch deck)
9. `08 — Decisions` (§§20–22, as Figma pages with both options shown side by side, see §22)

### 19.3 Component naming (exact)

`Button/Primary`, `Button/Secondary`, `Button/Ghost`, `Button/Danger`, `Button/Danger-Secondary`, `Button/Success`, `Button/Icon`, `Form/TextField`, `Form/Select`, `Form/TextArea`, `Form/Checkbox`, `Form/Radio`, `Form/DatePicker`, `Form/Stepper`, `Card/Shift`, `Card/Talent`, `Card/Section`, `Card/Feature`, `Nav/SideNav`, `Nav/TopBar`, `Nav/ShellTabBar`, `Nav/Breadcrumbs`, `Modal/Dialog`, `Modal/BottomSheet`, `Modal/Confirm`, `Toast/Success`, `Toast/Error`, `Toast/Info`, `Tabs/Segment`, `Tabs/Underline`, `Badge/Status`, `Badge/Count`, `Pill/Chip`, `Avatar/Initials`, `Avatar/Photo`, `Progress/Bar`, `Progress/Steps`, `Progress/Ring`, `Table/Default`, `State/Empty`, `State/Loading`, `State/Error`, `Chat/List`, `Chat/Composer`, `Chat/Bubble`, `Calendar/Month`, `Invoice/List`, `Invoice/Detail`, `Icon/16`, `Icon/20`, `Icon/24`, `Icon/32`, `Template/LinkedIn-Post`, `Template/Instagram-Post`, `Template/Facebook-Post`, `Template/TikTok-Concept`, `Template/Email-Marketing`, `Template/Onboarding-Web`, `Template/Onboarding-Mobile`, `Template/ShiftBoard-Web`, `Template/ShiftBoard-Mobile`, `Template/TalentBoard-Web`, `Template/TalentBoard-Mobile`, `Template/Pitch-Cover`, `Template/Pitch-Content`.

### 19.4 What the Figma build must not do

- Do not build a component the code does not have a use for (no generic "hero card" that matches nothing in the inventory).
- Do not bake a placeholder photograph into a frame and present it as the product's photography. Mark every unverified image "PLACEHOLDER — verify before shipping" (§7.6).

### 19.5 The return leg — Figma back into code (owned by the Figma plan, not this guide)

This guide is one-directional: document → Figma. The return leg — Figma tokens and components flowing back into `frontend_mobile/constants/tokens.ts`, `theme.ts` (Paper 5 / MD3, §4.5) and the web MUI themes (`sleekTheme`, `publicTheme`) — is owned by the ChemistTasker-to-Figma plan (`chemisttasker-to-figma-plan`), not by this document. Do not treat a Figma variable as shipped until the plan's token-sync step (Tokens Studio / Style Dictionary) has written it back into code and the brand-identity test passes. The Figma variable names in §18 are chosen to map 1:1 to the `--ct-*` CSS names so that sync step is mechanical.
- §§20–22 are DECIDED (1 Dec 2026). Build the decided set (Inter + Outfit; logo-pixel tokens; Set A navy replacing the dashboard purple). The Decisions pages (§19.2, page 08) remain as the record of both options and the decision — they show what was considered and what Eslam picked; they do not re-open the decision.
- Do not use the mobile non-brand persona palette (#4F46E5 etc.) anywhere in the library (§4.2).

---

# PART THREE — DECISIONS (DECIDED 1 DECEMBER 2026)

## 20. DECISION 1 — Fonts: Figtree (Set A) vs Inter + Outfit (the code) — DECIDED 1 Dec 2026

**Status: DECIDED 1 December 2026 — Option B, Inter + Outfit (the code).** Eslam decided Option B, Inter + Outfit — against the earlier Figtree recommendation (see below). Reason: Figtree vs Outfit near-identical, zero migration cost, Inter better for dense UI text, mobile already Outfit + Inter. Both options are shown below for the record; Option A is superseded, not deleted.

### Option A — Figtree (Set A, this draft's earlier face) — SUPERSEDED

- **What it is:** one family for display and text, hierarchy from weight and size. Display 700, text 400/500/600. Google Fonts, SIL OFL 1.1.
- **Why Set A chose it:** one family is the simplest system to maintain; Figtree's rounded geometric forms echo the logo's rounded wordmark; it is distinct from the Inter default that every SaaS product ships with.
- **What changes if it wins:** the code's font loading changes: `@fontsource/inter` + `@fontsource/outfit` are replaced by Figtree (web: `@fontsource/figtree`; mobile: `@expo-google-fonts/figtree`); `public/theme.ts` and `sleekTheme.tsx` typography blocks change family names; the type scale in §3 stays exactly as written (sizes, line heights, weights, tracking do not change); the mobile display face changes from Outfit 500 to Figtree 600/700 at the same sizes.
- **Cost:** a font migration across three frontends (Next, Vite, Expo) plus the Figma library. Every screen must be re-checked at the new face. Figtree is wider than Inter at the same size, so some labels will wrap.
- **Risk:** Figtree was not visually verified loading in this draft's working environment (fonts.googleapis.com was blocked in the v1 audit sandbox, see v1 §7). Confirm in a live browser that Figtree actually loads before calling this option passed.

### Option B — Inter + Outfit (the code's current pair) — DECIDED 1 Dec 2026

- **What it is:** Inter for body/text, Outfit for display/headings. Both Google Fonts, SIL OFL 1.1. Already loaded everywhere current: `@fontsource/inter` + `@fontsource/outfit` (web), `@expo-google-fonts/inter` + `outfit` (mobile); `public/theme.ts` (body Inter, headings Outfit 600, h1 −0.04 em / 1.05); `sleekTheme.tsx` (body Inter, display Outfit); mobile `tokens.ts` (display Outfit 500, body Inter).
- **Why it is the serious alternative:** it is already shipped, already loaded, and already tested in the product. Choosing it costs nothing to implement. Outfit's geometric display face is close in spirit to Figtree, and Inter is the most proven UI text face available.
- **What changed now that it has won:** nothing in code. This document's §3 now reads display as Outfit 600 (headings) / 700 (display), text as Inter 400/500/600, display tracking −0.04 em (the code's value). The earlier draft's −0.03 em display tracking was the Figtree equivalent and is superseded. The tokens CSS now carries Inter + Outfit as the active stack, with Figtree as the commented-out alternative (§18, and the CSS file itself).
- **Risk:** Inter + Outfit is the default pairing of a very large number of products. The brand loses the one-family simplicity and some distinctiveness. That is a judgement about distinctiveness, not a measured failure.

### Recommendation (judgement) — SUPERSEDED by the decision above

The earlier recommendation was **Figtree, Option A**, because the brand's job is to be recognisable, and one family that echoes the wordmark is more ownable than the pairing every other product uses, and because the migration cost is real but bounded (a font swap). **But:** if the Figma library build finds Figtree wrapping labels or breaking the mobile display scale at the §3 sizes, Inter + Outfit wins on the evidence and this recommendation is withdrawn. The recommendation was conditional on the sizes holding. **Eslam decided the other way on 1 Dec 2026: Option B, Inter + Outfit.** The conditional clause no longer applies — the decision is made.

### What is NOT decided here

- The Arabic companion face (§3): still open — neither Inter nor Outfit covers Arabic. (This is a separate open gap, not one of the three decisions.)
- Whether the legacy Roboto/Arial declaration in `src/theme/theme.ts` is still imported (the inventory did not trace it). A code question, not a brand decision.

## 21. DECISION 2 — Tokens: code values vs logo-pixel values — DECIDED 1 Dec 2026

**Status: DECIDED 1 December 2026 — Option A, logo-pixel values.** Eslam decided following the recommendation as approved. Reason: tokens must match the logo mark, logo magenta passes contrast where code magenta fails, one shared file to change. Do not ship both: the five values differ in every colour; shipping a mix means the logo and the product disagree in plain sight.

| Colour | Code values (`brandIdentity.ts`) | Logo-pixel values (this draft, v1) | Gap |
|---|---|---|---|
| Navy | #06214A | #021F4C | Small |
| Purple / violet | #5222B8 | #421CAD | Largest — visibly different purple |
| Magenta | #D600C8 | #CD06BA | Small |
| Teal / cyan | #00BDD2 | #01C2D9 | Small |
| Blue | #008DDB | #028DE0 | Small |

### Option A — Logo-pixel values (this draft's base) — DECIDED 1 Dec 2026

- **What it is:** the colours sampled from the actual logo PNG pixels (Python/Pillow, v1 §1): #021F4C / #421CAD / #CD06BA / #01C2D9 / #028DE0.
- **Why:** the logo is the kept asset and the code tokens are just variables. Unifying means changing five hex values (plus the test in `brandIdentity.test.ts` that asserts the five exact code values). The logo stays as it is. It is also the cheaper direction on contrast: code magenta #D600C8 is 4.47:1 on white (fails body text by 0.03) while logo magenta #CD06BA is 4.85:1 (passes). The logo and the product then agree exactly.
- **What changes now that it has won:** `shared-core/src/constants/brandIdentity.ts` (five values), its test, `landing_next/app/globals.css` `:root` tokens, `public/theme.ts`, `sleekTheme.tsx`, mobile `tokens.ts` brand values, and every hard-coded use of the code values. The Figma variables are built from this draft's tokens as written.

### Option B — Code values (keep the code, re-dye the logo fills) — SUPERSEDED

- **What it is:** keep #06214A / #5222B8 / #D600C8 / #00BDD2 / #008DDB as the tokens, and re-dye the SVG fills in the optimised logo to match.
- **Why:** the code is already shipped and tested against these values; the test asserts them; changing the logo SVG fills is a smaller change than changing five hex values across three frontends and a test.
- **What changes if it wins:** the logo SVG fills (and the kit's SVG variants) are re-dyed to the code values; the PNG masters stay as they are (they are exact-pixel crops of the original and cannot be re-dyed without redrawing); the contrast tables in §4.3 change to the code-token rows (notably magenta #D600C8 at 4.47:1. The darkened text variants #A8009A / #C000B4 become load-bearing, not optional); white text on a #D600C8 chip fails and must never ship.
- **Risk:** the PNG masters and the SVG would then disagree with each other. The exact-pixel PNGs would show #CD06BA while the SVG showed #D600C8. That is a second discrepancy created while closing the first. It must be named and accepted explicitly if this option wins.

### Recommendation (judgement) — ADOPTED 1 Dec 2026 (Option A decided)

**Decision (1 Dec 2026): logo-pixel values, Option A.** The logo is the asset that cannot be re-created, the code values are variables, and the contrast arithmetic favours the logo set. Eslam decided this on 1 Dec 2026. Implementing it still touches a test and five files across three frontends.

**Warning, repeated in the CSS:** do not ship both. A product that uses #021F4C in the header and #06214A in the dashboard has not decided.

## 22. DECISION 3 — The existing Figma dashboard file: Set A navy vs the purple/magenta gradient — DECIDED 1 Dec 2026

**Status: DECIDED 1 December 2026 — Option A, Set A replaces the purple across the dashboard.** Eslam decided following the recommendation as approved. Reason: navy grounds the navy logo, fits the persona system, purple is unmerged Figma work. The purple/magenta gradient below is the superseded alternative, kept for the record.

**The fact (as briefed for this draft):** the existing Figma file "ChemistTasker Dashboard - Copy -" (file_key `m4xv4a7c2wruhlYK4RyCXe`) is purple/magenta gradient, **not** Set A navy. The dashboard in that file uses a purple/magenta gradient hero and styling; Set A specifies navy and white with one quadrant colour per section. These are two different looks for the same product.

**The question Eslam ruled on (1 Dec 2026):** does Set A replace the purple across the dashboard, or does the home page follow the dashboard's purple? His answer: Set A replaces the purple.

### Option A — Set A replaces the purple across the dashboard — DECIDED 1 Dec 2026

- The dashboard is rebuilt in Set A: navy headers, white cards, surface #F6F8FA, one quadrant colour per section, purple kept only as the pharmacist/talent accent (§4.2). The gradient hero in the Figma file is retired.
- **Consequence (now the decided direction):** the Figma dashboard file is reworked (or rebuilt) to Set A; the mobile gradient band (#061B54 → #361E82 → #60146D) is replaced by the Set A treatment. The product becomes one look everywhere.
- **Cost:** rework of the existing Figma file; the purple gradient is a substantial visual change, not a token swap.

### Option B — The home page follows the dashboard's purple — SUPERSEDED

- Set A is reinterpreted: the public/home surface adopts the dashboard's purple/magenta gradient as its hero treatment, and Set A navy becomes the dashboard's secondary rather than its primary.
- **Consequence:** this document's §4 (Set A palette) and §§12–17 (templates) would need re-writing for the public surface. The home page would no longer be "navy and white with one quadrant colour per section" (v1 §4, Set A). The brand would have two primaries (purple for public, navy for dashboard) and would need a rule for where each applies.
- **Cost:** a re-write of the public-surface guidance and a permanent two-primary rule to maintain.

### What this draft does about its own presentation

This draft is a written document, not a designed page. It has no gradient or navy hero to silently adopt. Where it describes a look, it describes Set A (the decided set) and records the Figma file's purple as the superseded alternative. It does not present the purple as decided. **The Figma library build (§19) builds the decided Set A look; the Decisions pages (§19.2, page 08) show both looks side by side as the record of what was considered and decided.**

### Recommendation (judgement) — ADOPTED 1 Dec 2026 (Option A decided)

The earlier recommendation was **Option A — Set A replaces the purple**, because one look everywhere is cheaper to maintain than a two-primary rule, because Set A is what Eslam picked, and because the purple gradient is the look of the file, not a decision Eslam has made about the brand. But the existing Figma file is real work by a real person, and reworking it is a real cost. **Eslam decided Option A on 1 Dec 2026.**

---

## Verification log — what was verified, and what was not

### Verified against a source (file + line, or repo path)

1. Headline "Locum shifts. Pharmacy teams. Better together." — `frontend_web/landing_next/app/landing-page.tsx`, hero H1.
2. Hero description, feature copy (six features), board copy, FAQ answers, final CTA, footer lines — same file, read in full (20,456 bytes).
3. Persona headings, details, benefits, tools, workspace titles, steps (Owner, Manager, Pharmacist, Locum Pharmacist, Assistant, Technician, Intern, Student, Junior Staff) — `frontend_web/landing_next/app/persona-data.ts`.
4. Pricing: "Clear, transparent pricing"; "No hidden fees. Built for pharmacy owners and growing organizations. Pharmacy staff use ChemistTasker for free."; Pay As You Go $0/month, $30 per locum shift, $80 per part/full time job, "No fee if shift goes unfilled"; Owner Subscription $30/month, 50% off fees, "$15 Locum / $40 Part/Full time", "Connect up to 5 internal staff per Pharmacy", "$5 per additional staff member"; Organisation "Contact us" + three org features; "Fair Cancellation Policies", 20% within 24 hours, 10% within 72 hours: `frontend_web/src/pages/PricingPage.tsx` (21,819 bytes, read in full).
5. "Subscriber Pro" is an internal code comment only, not a customer-facing plan name. Same file (the visible card title is "Owner Subscription").
6. Every contrast ratio in §4.3: re-computed with a Python WCAG 2.2 script for this draft; v1's numbers confirmed (16.12, 14.90, 10.49, 7.58, 6.71, 6.59, 6.57, 5.91, 5.38, 5.06, 4.92, 4.85, 4.47, 3.57, 2.16, 15.86, 9.21, 2.28, 3.60, 7.46). New: #64748B 4.76:1, #AA81E9 on #08111F 6.33:1, #EAF1FF on #08111F 16.68:1, #A9B8D3 on #08111F 9.44:1, borders #D9E2EC 1.31:1 / #94A3B8 2.56:1.
7. Logo facts (1491×1055, quadrants, Rx colours, tagline, kit structure, sizes, rules): v1 §1 + `~/workspace/chemisttasker-logo-kit/README.md`.
8. Code architecture, themes, tokens, icon sets, component inventory, mobile tokens (spacing, radius, touch targets, gradient, persona deviation): `chemisttasker-code-inventory.md` (repo head `1f00f6b4`).
9. Post-shift wizard steps (Details → Pay → Skills → Timetable → Visibility), inventory §4 (`shared/postShift/PostShiftForm.tsx`).
10. Landing auto-advance 7.5 s, `prefers-reduced-motion` handling, `aria-live="polite"` on persona detail, skip target: `landing-page.tsx`.
11. Four portrait photographs (David/Mina/Priya/Rahul) with file sizes and landing usage: inventory §6 + `landing-page.tsx`.
12. Focus ring: Next `public/theme.ts`, `MuiButton` `&:focus-visible`: `outline: '3px solid #00BDD2'`, offset 3 (read at head `1f00f6b4`). The draft's earlier claim that the ring was #0266B3 "matching" that theme was wrong; corrected to a double ring in §4.1/§10.2. Ratios re-computed for this pass: #0266B3 on navy 2.73:1 (fail), #00BDD2 on navy 7.07:1, #00BDD2 on white 2.28:1 (fail), white on navy 16.12:1, #0266B3 on #F6F8FA 5.55:1.
13. Mobile shell tab bar: `frontend_mobile/components/shell/ShellTabBar.tsx` (read at head `1f00f6b4`): max five tabs, bar 60 px (68 px with hero), hero circle 56 px with 26 px icon, regular icons 22 px (stroke 1.75 inactive / 2 active) in a 56×30 px pill, active = violet-tint pill + accent-strong icon/label, labels 11.5 px Inter Medium (semibold when active), inactive label `textSecondary` #3D4766. Tab lists per persona added in the gate-fix pass: owner/admin/organisation/worker/explorer sets read from `app/owner/_layout.tsx`, `app/admin/_layout.tsx`, `app/organization/_layout.tsx`, `components/shell/useWorkerShell.ts` and `app/explorer/_layout.tsx` at head `1f00f6b4` — see §8.4.
14. Pricing page H1: `frontend_web/src/pages/PricingPage.tsx:167`: `fontSize: { xs: '2.5rem', md: '3.5rem' }` (40/56 px) confirmed. Local theme h1 weight 800 (line 41); Next `public/theme.ts` button weight 800 — §3.3 rule 5 corrected to name both.
15. Boards pagination 20/page: v1 §9 (line 212 of `chemisttasker-brand-identity.md`) is the only source found — no per-page value was traced in the board code at head `1f00f6b4`. §§8.11/15/16 now flag it as v1-only, to confirm against board code at build time.
16. ShellTabBar tab lists per persona (owner: Home / Shifts / Post shift hero / Chat / More; admin: same, Shifts + Post shift gated on manage-roster; organisation: Home / Shifts / Pharmacies hero / Chat / More; worker (pharmacist / other staff): Home / Shifts / Invoices-or-Roster / Chat / More, no hero; explorer: Home / Shifts / Talent / Chat / More, no hero): read from `app/owner/_layout.tsx`, `app/admin/_layout.tsx`, `app/organization/_layout.tsx`, `components/shell/useWorkerShell.ts` and `app/explorer/_layout.tsx` at head `1f00f6b4`, 1 Dec 2026. (Correction: an earlier version of this item wrongly lumped Explorer into the worker set with Invoices/Roster as tab 3; Explorer has its own layout and Talent as tab 3.)
17. Decisions §§20–22 applied 1 Dec 2026: fonts Inter + Outfit (Outfit display 700 / headings 600, Inter text 400/500/600, display tracking −0.04 em, the code's value in `public/theme.ts`); tokens logo-pixel values (already this draft's base — no token value changed); look Set A navy replaces the dashboard purple (the mobile gradient band #061B54 → #361E82 → #60146D is replaced by the Set A treatment). Figtree, the code-token values and the purple gradient are kept in §§20–22 as the superseded alternatives, not deleted. The tokens CSS now carries Inter + Outfit as the active stack with Figtree as the commented-out alternative, and its two "OPEN DECISION — DO NOT SHIP BOTH" warnings are now "DECIDED 1 Dec 2026" notes.
18. Inter + Outfit font loading verified 1 Dec 2026 for the PDF: vendored static TTFs in the PDF build (`chemisttasker-brand-identity-v2-build/fonts/`, instantiated from the OFL variable fonts with fontTools 4.46.0, SHA-256 pinned in `build_v2_pdf.py`). Inter/Outfit OFL texts checked — no Reserved Font Name declared for either face. The rebuilt PDF's changed pages (§3 type scale, §§20–22) were rendered and read by eye. Self-hosted WOFF2 files for Inter (400/500/600) and Outfit (600/700) exist in `ts-spaces/chemisttasker-your-3-decisions/assets/fonts/` — that proves the files and the self-hosted approach, not that the brand-identity artifact itself loads them; the artifact's own font loading is still unverified (see NOT-verified item 1).


### NOT verified — said plainly, not papered over

1. **Font loading in a live browser — PARTLY CLOSED 1 Dec 2026.** Inter/Outfit loading is now verified for the PDF: it embeds vendored static Inter/Outfit TTFs (SHA-256 pinned in the build script), and the rebuilt PDF's changed pages were rendered and read by eye. What is still NOT verified: (a) Figtree loading in a live browser — moot now, since Figtree is superseded (§20 decided 1 Dec 2026); (b) the brand-identity artifact's own font loading — the artifact could not be edited or inspected in this pass (no `artifact.edit` available to the builder), so whether it renders Inter + Outfit from self-hosted WOFF2 files is still owed a live check before calling the font check fully passed.
2. **Colour-blindness simulation.** The rule is stated (§4.4); no simulation (deuteranopia/protanopia/tritanopia) was run in this draft. Run it on the two boards before shipping and file the result.
3. **Dark-mode link colour.** Computed in the per-page check (WCAG 2.2, Python): #7DD3FC on #08111F is 11.34:1, #AA81E9 on #08111F is 6.33:1 — both pass. §4.5 now states the ratios.
4. **Status tint backgrounds** (`--ct-success-bg` #E6F4EA, `--ct-danger-bg` #FDECEA, `--ct-warning-bg` #FEF6D8, `--ct-dark-border` #22304D) are judgement values, not measured against the sleek theme's status tokens. Text-on-tint contrast was computed in the per-page check (success 5.81:1, danger 5.75:1, warning 4.54:1 — all pass AA); the tint values themselves still need verifying against `sleekTheme.tsx` before shipping. `--ct-dark-border` #22304D is still unverified.
5. **The existing Figma dashboard file's purple gradient.** The file ("ChemistTasker Dashboard - Copy -", `m4xv4a7c2wruhlYK4RyCXe`) was not opened or inspected by this draft; the purple/magenta-gradient description is taken from the task brief. Verify against the file before building §22's record side-by-side in Figma. The decision itself (§22, Set A replaces the purple) does not depend on that check.
6. **Whether the legacy Roboto/Arial theme (`src/theme/theme.ts`) is still imported**, and whether every listed route renders. Not traced in this draft (the inventory flags both as not verified).
7. **Persona photographs.** Whether each `/assets/personas/` image is a real, permissioned photograph (vs stock/placeholder) was not verified. Figma must mark them "PLACEHOLDER — verify before shipping" (§7.6).
8. **Arabic companion face.** No Arabic face is picked in this draft (§3). IBM Plex Sans Arabic / Noto Naskh Arabic are named as candidates, not decisions.
9. **IBM Plex Mono for shift times/rates (§3.1).** A proposal, not a code fact — the code uses no mono face.
10. **Logo-kit file completeness.** The kit README was read; individual kit files (e.g. every PNG at every size) were not opened one by one. The kit is referenced, not rebuilt, per the brief.
11. **ShellTabBar badge counts.** No badge element was seen in `ShellTabBar.tsx`; the tab-badge colour follows §8.8 by judgement, not by a code read.
12. **Mobile date/time picker behaviour.** Whether the code opens a native picker, a bottom sheet, or a custom popover was not traced; §8.2 specifies native-or-bottom-sheet as the Figma rule — confirm against code at build time.
13. **Onboarding and shift stepper sequences** (Profile → AHPRA → Availability → Done; Find → Apply → Confirm → Worked). Found in the per-page check to be v1-only: `OwnerOnboarding.tsx` at head `1f00f6b4` contains no step list, and AHPRA there is conditional on role PHARMACIST or an existing AHPRA number. §§8.10/14 now say so and require confirming the real step lists against code at build time.
14. **ShellTabBar tab badges and invoice action wording.** No badge element was seen in `ShellTabBar.tsx`; tab badges in §8.4 are proposed, not a code fact. "Mark as paid" / "Send" / "Download PDF" in §8.15 are proposed labels, not traced to `InvoiceDetailPage.tsx`.
15. **Persona photographs beyond the five viewed.** Directory listing at head `1f00f6b4` confirms the filenames in §7.1 exist, but only five persona photos were individually viewed in the assets register; the other five (including `pharmacy-team.png`) are listed, not viewed. All stay PLACEHOLDER until viewed and verified.

---

*End of v2 draft. Companion file: `chemisttasker-brand-tokens.css`. §§20–22 are DECIDED (1 Dec 2026) and applied in this document; the copy/humanizer, UI/UX and senior reviews follow under the Front Package pipeline. This draft is the Design agent's input to that pipeline.*
