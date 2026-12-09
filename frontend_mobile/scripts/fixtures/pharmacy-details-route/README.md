# Expo pharmacy overview route fixture

From a checkout with locked Expo and Web/e2e dependencies, run:

```sh
CT_PHARMACY_EVIDENCE=/tmp/pharmacy-evidence node frontend_mobile/scripts/fixtures/pharmacy-details-route/check.mjs
```

Optionally set `CT_CHROMIUM_PATH`, `CT_PHARMACY_PORT` or `CT_PHARMACY_CASE` (a scenario or `role:scenario`). The same fixture on the preceding source with `--baseline` captures all three healthy role entry points plus the original no-retry outage and switched pharmacy overwritten by a late result.

This mounts the current Owner, Organisation and Admin Expo route exports with the actual Shared Core transport and shared pharmacy UI on React Native Web. Browser-overridden GETs use exact synthetic pharmacy IDs, credentials and responses. Platform chrome and navigation are seamed; the back action verifies the destination URL, not the destination screen. This does not exercise mutations, backend access policy, platform-specific UI or installed-device acceptance.

Use `--lists` to check the two actual bare lists, `/admin/pharmacies` and
`/owner/pharmacies`, separately from their detail routes. Build Shared Core
from the checkout first (`cd shared-core && npm run build`). The delegated
list uses a synthetic already-authorised pharmacy read, has a temporary
503 and a held exact retry, and checks staff counts only for the returned
pharmacy. The Owner list keeps the real pharmacy visible when its staff
count fails, then uses the existing count-only retry with the same GET.
There are no mutations, real pharmacy data or backend role acceptance.

Use `--members` for the six real pharmacy-specific Staff and Locums
route exports across delegated Admin, Owner and Organisation. Each route
is mounted at 320px with 140% text, with a failed exact synthetic
membership GET and one keyboard-activated retry on the same pharmacy.
The suite also checks late responses after pharmacy/account switches,
403 fallback to Pharmacies, 401 sign-in return path, and true empty data.
The managers' ancillary pending applications read remains a synthetic
empty read. No invitations, reports, messages, changes, external
navigation or writes. `--members --baseline` checks original outage
states and captures matched healthy controls on the previous source.

Use `--toolbar` for the six staff/locum manager surfaces at 320px/140%
and 390px/100%. Both action buttons must fit, the second moves to a new
row only at compact width, and there is no horizontal document overflow.
This checks the established buttons' layout without opening or using them.
Before the compact wrap change, use `--toolbar --baseline` to verify
the inherited clipping and standard layout.

Use `--role-badges` to also check mounted assistant and pharmacist labels
through all six manager paths at both widths. It asserts normal-text
contrast at least 4.5:1 against the existing semantic fill. On the source
before the badge text fix, add `--original-badges` to see the failing
contrast without changing the layout assertions or activating an action.

Use `--owner-team-index` for the actual workspace-selected Owner Staff and
Locums index routes, distinct from the nested pharmacy-specific pages.
Each case checks a held retry for the same pharmacy after a synthetic 503,
then checks the expected employees or locums, with management tools hidden
until the list is known. With no pharmacy selected the workspace choice
opens the actual My pharmacies screen, without a membership read on the
index. No invitations, messages or member actions are sent.

`--owner-legacy` mounts the exact older `/owner/pharmacy` Expo entry. It renders the existing owner pharmacy list, verifies its per-pharmacy count retry and confirms that the compact card keeps the pharmacy name readable at 320 px / 140% text. All requests are synthetic reads; no claim, edit, deletion or invitation is performed.
