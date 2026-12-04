# Phase 4 Wave 33: accurate roster coverage state and guidance
## Source and scope
- Before: `08e96839f8758b3197dfbf7e596ada0b3beb3681`, tree `9a3a5e747ba3e427f074a629fd6c2b588183cc80`.
- Final exact app: `e9055dd28cda71c1de66ab923087b48f2704a605`, tree `d50b7f7df88c18c86e7b208b7e5c023dc5b35fd2`; final app plus verified test fixture: `afa6748ad5468859ac6b420511019d7824f2f244`, tree `64de9a3aa2afa3d0b72b468883f72a1d26a55b93`. All after PNGs use this exact app. Initial status/copy-only runtime `f37e46be` and contrast-first `42727579` are intermediate, not final evidence.
- Actual delegated manager route: `/dashboard/admin/155/manage-pharmacies/roster?workspace=internal&pharmacy_id=155`. Synthetic Roster Manager, site 155, period 601, Brisbane/ISO Monday 30 Nov 2026. Scope is **Coverage and validation**, not roster operations.
- Both read contracts must agree for this evidence: GET roster period and separate GET workforce roster workspace use matching authoritative status/site/week, revisions and coverage. Earlier mock fallback with missing status and a distinct period was not valid evidence of a real draft/published conflict. No shared fixture or status inference from board state was introduced.

## What changed
The old archived panel used amber Draft even though the scoped API supplied ARCHIVED. The new status presentation has explicit contract-backed Draft, Published and Archived labels. Archived uses the neutral slate palette already present in this panel instead of amber editable-state styling. The revised badge remains separate from Draft r3 · published r3, which describes revision history, not current status.

Before, flagged Published and Archived weeks said “Review issues before publishing.” Now they say “Review the flagged coverage checks for this week.” Draft flagged guidance remains unchanged, along with clean/empty, loading/error, warning counts, shift times, details, permission/access and all mutation controls. No API, validation, staff/Day presentation or roster policy changed. The updated phone copy wraps to two lines (20px more for flagged non-draft cases); no new UI box, clipped content or loss of hierarchy. Layout dimensions for all other panel comparisons remain equal.

Independent visual review then found a consequential inherited dark failure inside this same panel: pale coverage facts on a light cream card (1.08:1), and low contrast on the purple action (1.89:1) and revision (2.07:1). The final uses canonical theme tokens for coverage-card surfaces, text, amber/green status, neutral border, revision text and purple action. This restores the hierarchy without changing status meaning, schedule facts, or layout. Only MUI’s keyboard-focus pulse was disabled on this button because its actual painted overlay swallowed dark text contrast; the violet tint, explicit two-pixel keyboard ring and normal pointer click ripple remain. No style overhaul, typography scale or plural copy changes. No actual archive, publish, unpublish, live permission queries, or real writes were attempted.

## Contrast evidence
| Target in flagged panels | Dark 1440 before | Dark 1440 after | Light 390 after |
|---|---:|---:|---:|
| Weekday, date and time | 1.08 | 6.19 | 4.70 |
| Role | 1.08 | 10.93 | 16.14 |
| Staff requirement/shortage | 1.08 | 7.90 | 6.04 |
| View checks, resting | 1.89 | 8.08 | 11.12 |
| Keyboard focus, after screenshot pixels | — | 6.51 | 9.40 |
| Revision history | 2.07 | 7.84 | 5.06 |

DOM evidence composites translucent backgrounds over the actual painted parent surfaces; the focused-action receipt also samples the actual PNG using its measured bounds, and the focused state visually inspected. Twelve expanded region axe sweeps report zero violations in the selected A/AA rules. Axe leaves an inherited manual ARIA check on the labelled generic outcomes group; not changed within this contrast assignment. The synthetic audit and explicit ratios are not blanket WCAG or assistive-technology acceptance. See `logs/screenshot-focus-pixels.json`, `logs/matched-panel-comparison.json` and each capture’s `coverage-observation.json`.

## Independent visual review
Scoped GO for the exact final dark/light focused appearance and original status/copy repair. Review compared real runtime images and independently verified 6.51:1 and 9.40:1 painted focus ratios. The focus-only follow-up does not change the unfocused screenshot pixels from the token correction, and the status, shortfall warning, detailed facts and primary layout remain intact. No blanket device/AT or release conclusion.

## Actual matched outcomes
- 390 light and 1440 dark, each Draft/Published/Archived and clean/soft warning. This is twelve contract-valid real Chromium render fixtures. Six baseline checks reproduced the two known defects; seven baseline controls passed including 403. Final candidate **14/14**, including two explicit scoped 403 reads (390 light and 1440 dark), also verified on baseline: no local status chip, visible failure, and disabled View checks.
- For all twelve fixtures, opening/closing View checks by Enter retained keyboard focus, warning evidence and the exact covered/short staffing facts. All twelve numeric outcome/revision chip lists match before/after. No content or evidence hidden. Draft and Published clean control text and previously accepted data remain exact; final theme-token contrast treatment intentionally changes pixel colours.
- Four adjacent prior Day and Staff representative cases passed. Live business rules and final acceptance unchanged. Full Vite build and application project TypeScript `tsc --noEmit -p tsconfig.app.json` passed; existing bundle advisory is not a performance benchmark.
- Start with `light-390-archived-clean/coverage-collapsed.png`, `dark-1440-published-flagged/coverage-collapsed.png`, and `light-390-published-flagged/coverage-open.png` from each side. Per-case `coverage-observation.json` records exact labels, scoped reads, no blocked mutation attempts, no external requests and empty page error arrays. Exact size/pixel comparison in `logs/matched-panel-comparison.json`.

Test replay: candidate fixture is `frontend_web/e2e/frontend-roster-day-planning.spec.mjs`, use `--grep "coverage shows|coverage 403"`. Use locally served exact Vite production builds with `VITE_API_URL=http://127.0.0.1:8000 VITE_API_BASE_URL=http://127.0.0.1:8000`; test config uses the port of that build, en-AU, Brisbane and reduced motion. For optional expanded-region axe, set `CT_COVERAGE_AXE_FILE` to a locally installed axe-core browser script. Candidate fixture is shared against baseline runtime for the comparison; old failures occur after screenshots and observations. No real account login needed.
