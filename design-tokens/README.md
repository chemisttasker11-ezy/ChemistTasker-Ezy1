# ChemistTasker design tokens

The single machine-readable token source for Vite, Next and Expo, generated from the design decisions in `docs/frontend/VISUAL_SYSTEM.md` section 0.1: handbook-approved brand colours (UX & Frontend Handbook 2026), violet action and navy identity, OKLCH ramps around the exact brand colours, designed light and dark roles, type, radius, shadow and motion. Application rules: [`docs/frontend/VISUAL_SYSTEM.md`](../docs/frontend/VISUAL_SYSTEM.md).

| File | What it is |
| --- | --- |
| `build-tokens.mjs` | Generator. OKLCH ramps (11 steps, consistent chroma) around the exact brand colours, designed light and dark semantic roles, type/space/radius/shadow/motion scales. Exits non-zero if any required contrast pair fails. |
| `chemisttasker.tokens.json` | DTCG tokens: primitive → semantic (light, dark) → typography. |
| `theme.css` | The same tokens as CSS variables (`:root`, `[data-theme="dark"]`, reduced motion). |
| `contrast-report.md` | Every required pair with its computed WCAG ratio, plus the ramp checks. |

Regenerate after changing brand values: `node design-tokens/build-tokens.mjs`.

Method follows the brandkit skill (plugin87/ux-ui-agent-skills, MIT): primitive → semantic → component, OKLCH ramps, dark designed rather than inverted, WCAG checked on the token source in both themes. Only its documentation was used; no third-party code is run. Brand voice, logo and palette rules come from the repo's Brand skill (`.agents/skills/brand`) via `docs/brand-guidelines.md`.

Rollout (VISUAL_SYSTEM section 15): Vite maps these values onto its existing `--ct-*` variables in `sleekTheme.tsx`, Next imports `theme.css`, Expo derives `constants/tokens.ts`, and a contract test fails CI when a client drifts from this file.

Ramp 500 steps pass 4.5:1 on white except magenta 500, which is the brand magenta itself (#D600C8, 4.47:1): an accent, not a text colour; magenta text uses #C000B4.
