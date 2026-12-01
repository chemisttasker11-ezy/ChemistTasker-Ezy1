# iOS persona-picker observation and bounded mitigation — 2026-12-01

The installed iOS journey on published `33d32617158f32a70077b20515c13c83b8244cea` failed its original exact Pharmacist-workspace assertion. The proposed input-stabilization change preserves that assertion and all later journeys. Its local controls pass; the underlying missed-input cause and fresh installed acceptance remain open.

## Published execution and build identity

[Native Full QA run 46634649320, iOS job 142597839799](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46634649320/job/142597839799), attempt 1, checked out `33d32617158f32a70077b20515c13c83b8244cea` directly. Its tree is `265c60638086e2fdc98e0406fc2f2ad88b4cce53`; PR merge `629eb6beb4a7f0f975d9e0b167e3a6c5f60fb802` has that same complete tree. Native app, shared-core and backend source trees are unchanged from the previous published `fab57231` checkpoint.

The selected-simulator password-manager setup, Release app compilation, arm64/signature/entitlement checks, simulator installation, pinned Maestro 2.13 driver rebuild and actual visible/closed Safari control all passed. The app was built with embedded JavaScript; no downloaded prebuilt app is substituted. Compiler-object caching restored a fallback key ending `458fc6b5c3888432427f70abb24122a2c25e21d2`, with `exact_hit=false`: 2,228 of 2,337 cacheable calls hit (95.34%), and 109 missed. The completed compile saved the new key ending `629eb6beb4a7f0f975d9e0b167e3a6c5f60fb802`. There is no separately uploaded app-binary digest, so no binary-hash identity is asserted.

## Actual failed boundary

The original journey completed login, the explicit biometric-enrollment decline, Pharmacist-to-Admin selection, Pharmacy A-to-B selection and an app restart proving that Pharmacy B persisted. It then opened the Admin workspace picker and attempted the original `Pharmacist` tap.

At 11:43:20.148 UTC, Maestro resolved the enabled, unchecked Pharmacist row at `[20,776][382,832]`. At 11:43:20.430 it reported using its trusted pre-wait hierarchy because the settle result was null; it targeted `(201,804)`. XCTest and the app log record touch dispatch. Maestro marked the tap complete at 11:43:21.342. The unchanged 30-second assertion for `Switch workspace. Current: Pharmacist` nevertheless failed at 11:43:52.516. The failure screenshot and hierarchy still show the open picker, Admin selected and the Pharmacist row available.

The app log also records an idle-animation-monitor warning at 11:43:16.311. This supports checking input stabilization but does not prove why the selection had no visible effect. The backend log contains 77 HTTP responses, all 200; it records no worker-dashboard transition after the attempted selection. No authorization or backend correction is supported by this evidence.

The Pharmacist-restart assertion, deep links, camera, Package C/calendar, engine/posting/leave, invoice/PDF/system-share, location and profile-networking stages were not reached. The previously added exact camera scroll was therefore not exercised in this run. Earlier-source passes remain separate; this failed journey is not an installed-app acceptance pass.

## Bounded change and unchanged requirements

Source commit `2dd2be2a8bc3274c8a8aca1b1784db57f7b1a266` adds one `waitForAnimationToEnd` with `timeout: 5000` immediately after opening the iOS Admin picker and before the original Pharmacist tap. The [pinned Maestro 2.13 implementation](https://github.com/mobile-dev-inc/maestro/blob/cli-2.13.0/maestro-client/src/main/java/maestro/Maestro.kt) uses screenshot stability for this command. Reaching this wait's maximum duration does not establish the selected role; the original exact 30-second role assertion still decides success.

The complete workflow is byte-identical to published source after removing that three-line insertion. Android is unchanged. All 43 original iOS commands remain in their exact order within the new 44-command flow; the camera scroll, calendar permission observations, business mutations, verifier commands and existing timeouts remain intact. No selection replay or app-code change is included.

The phase runner's closed command allowlist required explicit registration. It now permits this exact integer-5,000 wait only once, at the top-level common-flow Admin-to-Pharmacist boundary and immediately before the unchanged exact postcondition. Arbitrary durations, extra/optional options, nested or repeated waits, other positions and Package C insertion fail closed. Existing command reconstruction, permission, reset and script guards remain.

## Local verification and retained failures

From the isolated source checkout:

```sh
/workspace/scratch/56f2a681d560/ct-venv/bin/python -m unittest discover \
  -s frontend_mobile/scripts -p 'test_*native_acceptance*.py' -v
```

The first workflow-only candidate ran the existing 52 controls and produced 13 failures plus one error because the closed runner rejected the newly introduced command. That failed log is preserved. After the narrowly constrained registration and two additive negative-control methods, the same cohort passed **54 tests, zero failures/errors/skips, in 14.191 seconds**. The existing process-boundary controls still prove exact phase order and stopping after failures. No native simulator execution occurred locally.

Independent review verified the immutable three-file source, exact workflow restoration, original command order, negative controls and both terminal logs. This is an input-stabilization mitigation supported by the observed boundary, with actual effectiveness still requiring the original installed journey on a fresh hosted source.

## Evidence hashes

Raw logs, selected images/hierarchies and the complete GitHub artifact remain local under `/tmp/ct-33d32617-native-artifacts`; no raw runtime artifact is committed. The source/control receipt and exact comparison are retained as `/tmp/ct-ios-persona-stability-review-receipt.json` and `/tmp/ct-ios-persona-stability-source-comparison.json`.

| Evidence | SHA-256 |
| --- | --- |
| Native iOS artifact `15484625286` | `8a989b577026da25a56d09e07b9f60037f7becef5e3e13028edcc96c53d813bd` |
| Complete iOS job log | `35247335b066a748fef80fb5a4a7cf57f264809190862d11160a0433e3249910` |
| Failed picker screenshot | `deefedffd866e2ddfa8a13c63cd838b9dbcd6c79bd40169d73e93282509b4aa5` |
| Failed picker hierarchy | `f8127c910dea2caf3ae24a31574f13f80facc1521de27a8d38ff06aae0dc4809` |
| Executed common commands | `8ba44b2d7fc58b035d9170b35a95cddbde2f95c5a908137ad33811157b15dc47` |
| App diagnostic log | `8b7b64cdf901183d3bb8e88ce995c9b4de19b94baa6df45bd183bd65a940bfae` |
| Backend log | `266449073669c7f16daf661b020f1e6d5a2bcfff21b497fd7b2bf8e705844e57` |
| Initially rejected registration controls | `40fed1252fb9de45400b7e2ecba8f02f3b9219ce7778f421f0e3b43097344d81` |
| Final 54 passing controls | `e28f833a35832803c873c90d1df12a5d267d2e955f2b5b370ef73f36147bbbbd` |
| Exact workflow/command comparison | `c6b329bc7f3abdd0da85a355f08449ae9363b09d005d511bc96ecbb76ac4cf10` |
| Frozen source and control receipt | `ebb49297a90e5bb515647426f0a33d5f7e452cd1d94393a52571453505727deb` |
