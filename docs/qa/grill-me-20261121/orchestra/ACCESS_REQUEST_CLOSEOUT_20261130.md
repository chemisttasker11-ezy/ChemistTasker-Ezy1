# GM01-Q15 — forbidden pages and explicit access requests

Continuation baseline: `30facc8bf663f983959ac373a7c3810d45ff3473`. This slice follows browser recovery `2824ee49` and closes owner-answer trace row 019 within A+B. It does not grant permissions, approve the complete package, change commercial rules, merge or deploy.

## Delivered behavior

- Vite retains every existing role/capability check and renders an explanation when a signed-in user is denied. The user can return to their own dashboard or deliberately submit an access-review message in a dialog. Opening or cancelling the dialog sends nothing. Offline and failed submissions keep the draft; pending requests prevent duplicate clicks. The dialog is keyed to account and route.
- Expo retains authentication, mobile verification, AHPRA and capability checks. The root and persona guards now route denied users to a dedicated explanation with an explicit request action. Contact is keyed to account and safe route context. Delayed responses after unmount cannot mark another draft clean.
- Next's hub access notice, publishing denial and unassigned dashboard provide an access-review route. The contact page accepts the same safe context, uses the current session's identity, keeps drafts during temporary same-user account-check failures and disables submission until that check recovers. An account or requested-path change remounts the form.
- Shared context accepts only a short local path, strips query strings and fragments, and rejects external, encoded, traversal and malformed paths. A request is not a redirect target or an authority claim.
- All submissions use the existing `POST /api/v1/users/contact/` support authority. The backend binds a receipt to the current authenticated user and accepts only `web` or `mobile` as source. Existing Next source values `public-next` and `web-org-pricing` were invalid; both are now `web`. Authenticated submissions omit CAPTCHA tokens; anonymous contact retains the backend's verification requirement. No membership or permission mutation was added.

This fulfills the owner's literal request to explain denial and let the person ask for access. Support can route the request to an authorised person. Automatic approvals, new pharmacy membership grants and supplier/provider acceptance are outside this slice.

## Verification and reproduction

All checks below use pinned repository dependencies. The local host is Node 24; CI's Node 22 remains a separate integration environment.

| Check | Observed outcome |
| --- | --- |
| Shared context tests | 11 passed |
| Built Vite browser access journey | 3 passed, zero skipped |
| Executed Next form/context components | 6 passed |
| Executed native contact and root auth guard | 17 passed |
| Existing native persona/billing routing controls | 18 passed |
| Existing web/Next auth/session controls | 35 passed |
| Backend receipt/no-grant contracts | 3 passed on real PostgreSQL after full fresh migrations; zero skipped |
| Shared, Vite and native TypeScript | Passed |
| Next TypeScript and production webpack build | Passed |
| Vite production build | Passed |

Commands from the repository root:

```sh
npm run build --prefix shared-core
npm run test:ci --prefix shared-core -- src/domains/auth/accessRequest.test.ts
node --test frontend_web/landing_next/migrated/components/accessRequest.test.mjs
node --test frontend_web/scripts/auth-flow.test.mjs
env -u NODE_PATH node --test frontend_mobile/scripts/contact-navigation.test.cjs frontend_mobile/features/support/contactModel.test.mjs frontend_mobile/scripts/auth-root-shared-aliases.test.cjs
env -u NODE_PATH node --test frontend_mobile/scripts/persona-shell-route-registration.test.cjs frontend_mobile/scripts/billing-notification-routing.test.cjs
node frontend_web/node_modules/typescript/bin/tsc --noEmit -p frontend_web/tsconfig.app.json
env -u NODE_PATH node frontend_mobile/node_modules/typescript/bin/tsc --noEmit -p frontend_mobile/tsconfig.json
npm run typecheck --prefix frontend_web/landing_next
npm run build --prefix frontend_web/landing_next -- --webpack
```

The Vite browser test is `frontend_web/e2e/frontend-access.spec.mjs`. Build Vite with API roots `http://127.0.0.1:8000` and public site `http://127.0.0.1:3000`, serve the build on `127.0.0.1:4173`, then run `npm test -- frontend-access.spec.mjs --workers=1` in `frontend_web/e2e`. The established hermetic API fixture exercises the actual rendered production build without real providers. It verifies no protected pharmacy/leave fetch, cancellation with no POST, offline preservation, a 503 retry, a safe receipt payload and successful authorised-manager access.

For backend reproduction on real PostgreSQL, use the committed disposable runner with a fresh cluster and `-- test users.test_access_requests --keepdb --noinput -v2`. No email is delivered; the existing delivery boundary is mocked. The tests exercise the real HTTP endpoint, serializer, database receipt and authenticated authority. The ordinary `manage.py test users.test_access_requests --settings=core.postgres_test_settings` command also works with a configured synthetic PostgreSQL environment.

## Failed runs and environment limits

The first new Vite test expected the server's raw 503 detail, but the established shared transport deliberately redacts 5xx payloads. The application now displays an actionable fixed retry message for 5xx responses and the test verifies it without changing that transport protection. The corrected run passed all three journeys.

The normal local Next Turbopack build refused our dependency symlinks because they resolve to the sibling integration checkout outside its workspace root. No bundler/configuration gate was weakened. The supported `next build --webpack` command completed with TypeScript and prerendering; its output-file-tracing warnings are the same sibling-dependency limitation. The integrated checkout must run the default production build with its own installed dependencies before release.

Chromium 153.0.8010.0 was used for functional browser verification in this workspace. The Playwright-pinned download was unavailable, as already recorded in the browser recovery note. This is not Windows visual acceptance or a native device/provider test. The strict screenshot gate is unchanged.

## Evidence

The adjacent `evidence/access-request-20261130` directory carries portable synthetic test outputs and a manifest of SHA-256 hashes for the tested source. No external workspace is needed to read the proof or rerun the committed tests. The suite counts describe separate targeted groups and must not be added to historic package-wide totals as if they were all unique tests.
