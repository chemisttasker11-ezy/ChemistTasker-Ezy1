# Expo post-shift route checks

Run the app’s standard frontend dependency installs, including `frontend_web/e2e`, and build Shared Core as for normal mobile development. Install Playwright Chromium for the e2e workspace or set `CT_CHROMIUM_PATH` to an existing Chromium binary. From the repository root:

```sh
node frontend_mobile/scripts/fixtures/post-shift-route/check.mjs
```

The runner starts and stops a local Vite renderer on loopback (override the port with `CT_POST_SHIFT_FIXTURE_PORT`). Set `CT_POST_SHIFT_EVIDENCE` to a local output directory for screenshots. A worktree that intentionally shares installed modules can set `CT_POST_SHIFT_FIXTURE_WORKSPACE` to the private directory holding those modules so Vite can serve them. This is an opt-in companion check, not automatically collected by CI.

The renderer mounts the exact Expo file-route exports for owner, organization and delegated admin. It uses the real posting wizard, scope rules, React Native Paper theme and Inter/Outfit faces, private draft component, and Shared Core request adapter. It supplies local contexts and substitutes native-only device, navigation and storage seams. The `.invalid` transport never connects to a server; the browser blocks non-loopback requests. Draft mode accepts only an explicit private draft save. Review mode accepts only exact rate and fee estimate requests for the synthetic date and pharmacy (read-only previews using POST); any publishing, draft save or purchase request fails the fixture.

Use `--draft` for the workspace readiness, scoped private save and exact unconfirmed draft retry checks; use `--review` for keyboard selection and recovery at a missing/invalid date, exact preview requests, the existing expanded read-only board date and Back preserving the slot. The normal invocation runs both. The fixture renders the actual board preview; it does not accept or exercise the worker board outside that preview, native date pickers, installed Android/iOS, complete role sign-in, purchase, live posting, notifications, or the full connected posting journey.

Use `--legacy` to mount the actual owner `/owner/shifts/create` file-route and follow its redirect into the real Post Shift entry. This checks the default pharmacy and a second already-authorised pharmacy after a retry at compact text. It starts with a clean local context, allows only the pharmacy and read-only description-template GETs, and asserts that the blank form entry does not save a draft, write storage or reach any review or posting action. It does not exercise the owner shell’s sign-in, legal/financial calculations, or any native-device behavior.

`--delegated` mounts the exact nested `/admin/:pharmacyId/post-shift` app entry at 320 px / 140% text. A synthetic pharmacy read temporarily fails, retries by keyboard and restores the named authorized pharmacy. A separate route names a pharmacy outside the delegated user's roster scope while their active workspace still has access; the screen offers Back without any API calls. No draft save, submission, publishing or device acceptance.
