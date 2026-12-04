# Package C Explorer and public newcomer recovery

## Scope and recorded decisions

This reconstructs the remaining client slices described in `PACKAGE_C_WORKSPACE_RECOVERY_20261130.md`. The unavailable original worktree commits are not represented as recovered objects or reused test evidence. The owner decisions retained in `ANSWER_TRACE_131_260_20261130.md` require public browsing across roles (GM24 Q21), hiding the empty Explorer Community Shifts tab (Q22), a **New to pharmacy** public role filter (Q28), and keeping Careers/learning articles (OD15).

The Vite and Next public board now share the canonical display-label mapping: **New to pharmacy → EXPLORER**. All six role options remain available before a matching advertisement exists. Repeated role filters, organization scope, page changes, refresh, and request-order protection remain in place. Unknown nonempty filters remain explicit instead of silently becoming an unrestricted query.

The anonymous public queryset now excludes `is_roster_container=True`. Ordinary slotless full-time and part-time advertisements remain public. The endpoint still permits broad browsing by a signed-in Explorer while the existing authenticated application authority limits them to permitted newcomer opportunities.

Explorer native Home loads the authorized Public opportunities once. It preserves the separate recommendation, personal shift activity and Talent Board sections, and all existing quick actions including Learning. It handles both plain-array and paginated results, displays ordinary slotless full-time/part-time advertisements without inventing dates, and shows an explicit Public read retry without a false Community partial-failure warning. Private Home state is keyed to account/session; prior-account responses and retained callbacks cannot repopulate or navigate the new account. Refocus during an interrupted refresh releases the new request's refresh indicator.

Vite Explorer Shift Centre now exposes Public only and ignores unavailable tab callbacks. Existing direct Community/Confirmed/History routes already redirect to Public and are exercised. The native policy was already Public-only; its stale earlier tests expected Community and now assert the recorded current requirement, including the absence of a redundant one-tab switcher, stale Community URL fallback, and unchanged worker/manager controls. The original tests and assertions for worker/manager behavior are retained.

## Source-specific verification

- Actual Vite/Next public page controls, actual native Home and Explorer Learning route, actual Vite/Next learning pages, route declarations, policy controls and existing model controls: **41 passed**.
- New focused PostgreSQL endpoint tests plus existing public sitemap controls: **9 passed**, using PostgreSQL 16 with `fsync=on` and the normal migrations. The seven new tests cover anonymous/Explorer/owner roster exclusion, repeated role filters, slotless advertisements, public visibility boundaries and real newcomer-versus-clinical application behavior.
- Before the product correction, four of those seven backend test methods failed with six assertions (the multi-actor subtests each reproduced the leak); three positive controls passed. Before the public/Home client corrections, **16 of 21** selected actual-component cases failed and five positive controls passed. The failures were ten public-filter cases and six Home behavior/isolation cases.
- Shared role mapping and real public transport query controls: **2 passed**. Shared, Vite, Next and Expo TypeScript checks pass. Changed native Home and its actual-component harness pass ESLint without warnings or errors.
- CI and isolated QA register the new client tests and the PostgreSQL public newcomer module. No appearance thresholds, screenshot baselines, skips or broad gate reductions are part of this change.

The required complete shared-core and mobile CI cohorts are tracked separately while they finish. This focused recovery record does not assert cumulative package acceptance or native runtime acceptance.

## Preserved learning behavior

The learning implementations remain available. Actual page/route tests verify `topic=career`, the Explorer career-discovery pathway, article navigation and unavailable-versus-empty recovery on web. The native route additionally exercises server search and pagination with the same Career query and its encoded article destination. Public role browsing is not used as authority to apply for clinical work.
