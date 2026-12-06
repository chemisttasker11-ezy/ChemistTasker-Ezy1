# Phase 4 working agreement: Dot and Claude

Owner direction (6 December 2026): Dot keeps working independently on Phase 4. Claude finalises the Phase 4 frontend as a premium product that keeps the ChemistTasker brand, adds visual richness and avoids an "AI look". The two streams are combined in this PR line, on top of PR #291 (or `main` once #291 is merged).

**Both streams follow [`FRONTEND_GOLDEN_RULES.md`](FRONTEND_GOLDEN_RULES.md)** (humanised copy, NA01 no dead ends, ST01–ST12, S01–S10, premium visual preservation, and its 15-point Definition of Done). Every batch states which checklist items it verified.

## Split by layer, not by route

| | Dot | Claude |
|---|---|---|
| Owns | Behaviour and states per route: recovery, empty/error/denied states, permissions, data correctness, larger text and narrow layouts, route coverage | The visual layer: brand tokens, typography, spacing, shared UI components, imagery, motion, premium polish per screen family, independent visual review |
| Files | Screen logic, data hooks, route entry files, recovery helpers | Theme/token files, shared UI components and assets, visual-only edits inside screens |
| Does not | Restyle screens or add one-off styles | Change behaviour, permissions, money, business rules or recovery logic |

If a change needs a file the other owns, say so in this PR before editing. A behaviour fix found during visual work is reported to Dot here, not fixed silently, unless it is a one-line safety fix agreed in the PR.

## How the code moves

1. Dot keeps the archive branch `backup/phase4-polish-20261203` for evidence. Claude never writes to it.
2. Each new Dot checkpoint is replayed (digest and expected-tree verified) onto this PR's branch as its own commit, exactly as the first 18 were. Conflicts with #291's fixes resolve in favour of #291's behaviour.
3. Recommended for Dot from now: publish lane work to a normal branch with CI (based on this PR's branch or `main`) instead of `[skip ci]` patch archives, so every batch is built and tested in GitHub Actions. Keep receipts short; track routes *accepted* (behaviour + visual review passed), not only routes *scoped*.
4. Claude's visual batches land as normal commits here, each with before/after screenshots, an independent agy visual review (four separate judgements: functional usability, visual sophistication, brand personality, emotional appeal), the plain gates, and a short note in this PR.
5. Nothing merges to `main` or deploys without the owner's approval.

## Visual direction (from Dot's plan, kept)

- One family, three expressions: owner dashboard (precision with warmth), worker shift cockpit (calm focal commitment), Pharmacy Hub (social, scope at a glance).
- Brand: navy/violet, Outfit/Inter, Lucide icons, real pharmacy photography and existing illustrations; one semantic token set across Vite, Next and Expo; no second design system.
- No AI look: no generic gradients/blobs, centred three-card heroes or emoji icons; real imagery, clear type hierarchy, one spacing scale, depth through layering; motion only where it explains state or navigation, with a reduced-motion alternative.
- Owner freeze stays: public Next boards, Talent Board and Job Board keep their current look (only correctness, safety, access and accessibility fixes).

## Order of Claude's visual work

1. Brand and token audit across the three clients; shared primitives (surfaces, cards, status, empty/error/loading, buttons, inputs) aligned to one scale.
2. Owner dashboard → worker shift cockpit → Pharmacy Hub → roster/cover → finance/invoices → kiosk → onboarding/sign-in → public site (outside the frozen boards).
3. Each family: Vite, then Expo and Next parity.

## Who writes code

Per owner instruction: Codex (`gpt-6.1-terra`, high) writes code, Claude reviews every diff and runs the gates, agy (Gemini) does visual review only and never edits ChemistTasker code.
