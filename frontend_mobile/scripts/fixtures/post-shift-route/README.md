# Expo post-shift private draft route checks

Run the app’s standard frontend dependency installs, including `frontend_web/e2e`, and build Shared Core as for normal mobile development. Install Playwright Chromium for the e2e workspace or set `CT_CHROMIUM_PATH` to an existing Chromium binary. From the repository root:

```sh
node frontend_mobile/scripts/fixtures/post-shift-route/check.mjs
```

The runner starts and stops a local Vite renderer on loopback (override the port with `CT_POST_SHIFT_FIXTURE_PORT`). Set `CT_POST_SHIFT_EVIDENCE` to a local output directory for screenshots. A worktree that intentionally shares installed modules can set `CT_POST_SHIFT_FIXTURE_WORKSPACE` to the private directory holding those modules so Vite can serve them. This is an opt-in companion check, not automatically collected by CI.

The renderer mounts the exact Expo file-route exports for owner, organization and delegated admin. It uses the real posting wizard, scope rules, React Native Paper theme and Inter/Outfit faces, private draft component, and Shared Core request adapter. It supplies local contexts and substitutes native-only device, navigation and storage seams. The `.invalid` transport never connects to a server; the browser blocks non-loopback requests. The only accepted fixture write is an explicit private draft save.

The scope is workspace readiness/access, a private save under each allowed pharmacy scope, and exact retry of an unconfirmed draft without quietly saving or discarding later edits. This does not accept the native shell, installed Android/iOS, complete role sign-in, review, purchase, live posting, notification delivery, or the full connected posting journey.
