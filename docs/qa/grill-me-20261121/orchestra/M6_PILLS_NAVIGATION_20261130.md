# M6 single native Pills menu — 30 November 2026

## Decision and scope

Owner answer row **126**, **GM-16-OD-11**, in
`../codex-handover/research/answers-all-379.txt` selects **B: put both in one menu
item**. The research description in
`../codex-handover/research/areas/GM-16-subscriptions-pills-fees.md` identifies
the duplicate Expo entries. This bounded correction starts from
`87d44765bd6edf42c37edb0c6d2d0993c8e867f0` and changes no backend, billing API,
price, reward or permission policy.

The destinations were not identical. `/owner/pills` and `/organization/pills`
open the shared `PillsScreen`, including wallet balance, ledger, pending
referrals, pagination and pharmacy context. `/rewards/pills` opens the existing
`TrustRewardsScreen`, which additionally displays the user's referral code.

The owner and organization menus now retain one **Pills** entry pointing to
their existing role-scoped page. The wallet page has a visible **Referral code
& rewards** action, opening the unchanged `/rewards/pills` destination. Every
existing wallet and rewards function remains reachable. Owner, organization,
admin and pharmacy-specific admin route files are retained; workers and
Explorers keep their existing rewards entry. No new read or mutation was added.

Product files:

- `frontend_mobile/app/owner/_layout.tsx`
- `frontend_mobile/app/organization/_layout.tsx`
- `frontend_mobile/roles/shared/pills/PillsScreen.tsx`

## Executed verification

The existing `frontend_mobile/scripts/parity-p2-navigation.test.cjs` now uses
the existing hook scheduler to execute the complete production layouts,
wallet component, route exports and rewards component. It presses the actual
menu navigation and wallet action, then checks the rendered referral code,
balance and history. The runtime checks also preserve the navigation guard,
owner/organization workspace identity, all existing wallet aliases, pharmacy
context and denial of a foreign role. Network/UI primitives are fixture
boundaries; the components and organization access policy are production code.

Before the product change, **two of nine tests failed**, one for each duplicate
menu; the existing deep-link and foreign-role controls passed. After correction,
the following combined command passed **66/66 tests with no skips**:

```sh
node --test scripts/parity-p2-navigation.test.cjs scripts/billing-notification-routing.test.cjs scripts/m4-finance.test.cjs scripts/parity-p2-qr.test.cjs scripts/parity-p2-roster.test.cjs
```

The command runs from `frontend_mobile/`. Full mobile TypeScript also passed:

```sh
./node_modules/.bin/tsc --noEmit
```

The first typecheck resolved an older cached shared-core build and reported
missing exports from the recovered cumulative work. That failure is retained
as `typecheck-stale-dependency.log`. The lane then built its exact current
shared-core source and linked that package in its own dependency overlay before
rerunning the same full mobile typecheck; no source allowance or compiler rule
was changed. Shared-core build evidence is `shared-build.log`.

Raw evidence is retained at
`/workspace/scratch/54e19c3ff692/pills-navigation-evidence/before.log`,
`after.log` and `typecheck.log`. The navigation test is already included by
the shared-core consolidation mobile workflow; no workflow gate is removed
or narrowed. This is executed component/navigation evidence, not a physical
device acceptance claim. The parent integration and publication owners record
the reviewed final commit and remote outcome separately.
