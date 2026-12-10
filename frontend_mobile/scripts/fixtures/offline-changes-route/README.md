# Saved changes route display

Run `node frontend_mobile/scripts/fixtures/offline-changes-route/check.mjs` with installed repository dependencies, built Shared Core and Chromium. Optional settings are `CT_CHROMIUM_PATH`, `CT_OFFLINE_CHANGES_FIXTURE_WORKSPACE` for workspace-contained symlinked dependencies, and `CT_OFFLINE_CHANGES_EVIDENCE` for a matched screenshot. `--baseline` characterizes the previous behavior with the corresponding base source.

The fixture mounts the real Offline Banner and Saved Changes route through React Native Web. It supplies an inert offline-queue view model, including a fictional note, rather than accessing phone storage or invoking any real queue action. The shell itself, server reads, native storage, background sync, permissions and installed-device behavior are outside this evidence.
