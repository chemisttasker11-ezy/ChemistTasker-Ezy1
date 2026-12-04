# iOS camera instruction viewport — 1 December 2026

## Actual hosted result

Native run [46642944330](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46642944330), iOS job [142626566192](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46642944330/job/142626566192), checked out **e7f476a3f0c1b95213e2386d6198c1a7f38c3393**. The job finished **failed** at 13:10:57 UTC. This record preserves that result.

Build, installation, the actual visible/closed Safari probe, Admin-to-Pharmacist selection, Pharmacist restart/persistence and the Shift Centre/Clock deep links passed before this failure.

The **Open camera** tap completed. The next, original **30,000 ms** assertion for **“Centre the kiosk QR inside the frame”** failed after 30,801 ms. The pre-button scroll was correctly skipped because Open camera was already visible.

## Evidence and diagnosis

The failure screenshot visibly shows the opened camera frame. Its hierarchy identifies **Attendance QR camera** at **[33,613][369,973]** in a **402 × 874** point viewport. The unchanged screen uses a 360-point camera frame and places the instruction in an absolute overlay at `bottom: 16`, with `minHeight: 48`. The parent page scrolls. The instruction is below the visible viewport; opening the scanner does not itself scroll it into view.

All 124 captured backend requests returned HTTP 200. No camera permission or API refusal is shown. This supports a viewport correction in the acceptance flow. It does not establish optical QR scanning on a physical iPhone.

| Retained evidence | SHA-256 |
| --- | --- |
| GitHub artifact **15490362483**, native iOS diagnostics ZIP | `dd949fbc389c58b43fc60b3c09b0870375857eb0f84f0e76830fa741d3f8583f` |
| Complete job log | `5483b154ecbc97182c0487eb0465b86b0a464120efcf3a0a8e376942317a50c3` |
| Failed instruction screenshot | `22037c8ca00b87c203a848299f35c5d8429219cae17f2d537a621b6cb57ac646` |
| Matching hierarchy | `0bc272c00c5a8c0548b39a40ffa73751ed7b3335df825547d7951d4b489526cb` |

Raw evidence remains under `/tmp/ct-e7f476a3-native-artifacts`. Independent diagnosis receipt: `df6e540bca33182bf87fadcfc8fa216e99dddcfcf0a7cbc8443fc77a9204060b`.

## Reviewed correction and preservation

Source commit **323358b34fb2a9316104ae67d4d125f492dd3f51** is based on the already-published continuation **268320cc80b379275e2c9531164bef81891e3b22**. Its native workflow and runner before this correction are byte-identical to the observed e7 source.

One iOS command is added immediately after Open camera: a downward `scrollUntilVisible` for the exact anchored text `^Centre the kiosk QR inside the frame$`, with a finite **30,000 ms** bound and `centerElement: true`. The existing exact instruction assertion retains its original **30,000 ms** timeout and position before the Package C subflow.

The supported operation set is unchanged. A narrow validator requires this unique top-level common scroll, exact options, preceding tap and following assertion. Negative controls cover removal, duplication, movement, nesting, Package C placement, broader targets, optional flags, altered durations and changed postconditions. The existing camera-button reveal remains supported. Application, fixture, permission, driver and business-replay behavior are unchanged.

Removing the six inserted lines restores the **entire original workflow byte-for-byte**. All original 44 common commands retain their values/order in the new 45-command flow; Android is identical. Original test methods and all runner functions except the validator have identical ASTs. **Attendance QR camera** is an unchanged Android assertion; it is not added to iOS.

Exact preservation receipt SHA-256: `3e5f8cc5d14f36540046d612807018ea8038a65f8ddccea85f142a7b74e58e1f`.

## Local verification and remaining acceptance

The affected control command, run from the isolated worktree, was:

```sh
/workspace/scratch/56f2a681d560/ct-venv/bin/python -m unittest discover \
  -s frontend_mobile/scripts -p 'test_*native_acceptance*.py' -v
```

With the original validator, **57 tests produced 24 failing subcases**, exclusively in the three new guard methods; existing controls passed. With the new validator, **57 passed**, zero failures/errors/skips, in **16.537 seconds**. These local source/process-boundary controls do not execute a simulator.

| Control record | SHA-256 |
| --- | --- |
| Preserved guard baseline log | `ff81bc6a6d189493694c281d5848a15691c9568f5e5e99381936f3e2d1267ef9` |
| Final 57-test log | `6d0e615d24301f26b2d3f80b7140eecc59207e3eabb02f86f9c96038db762b6a` |
| Independent immutable source/control review | `5345c3bdb07376e5d64e257d7d2492567ca76fe8b4899af29f4d6a3a0210088a` |

**Fresh installed iOS execution remains required.** Package C/calendar, engine/leave, invoice/PDF/share, location and profile-QR acceptance were not reached on e7. Local controls do not close that tail or prove physical-device scanning. The separate Android ADB interruption remains failed/incomplete and has no source remedy in this correction. This lane performed no hosted rerun or publication.
