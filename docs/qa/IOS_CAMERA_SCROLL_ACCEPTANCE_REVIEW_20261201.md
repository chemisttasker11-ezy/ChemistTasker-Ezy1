# iOS camera viewport correction — 2026-12-01

## Observed failure and scope

Published source `fab572310716aa612ff058035295442371ef445b`, tree `a3a6d3d8172fe9a4a0c55d1d718e6de45e006d00`, failed the original iOS common journey in [run 46624230064, job 142561603366](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46624230064/job/142561603366). Setup, compilation, the Safari probe, login, persona persistence and earlier deep links completed. After observing **Clock & breaks**, Maestro could not find **Open camera** at step 043. The failed screenshot shows loaded status, the location card and **Ready to scan**, with the scan instructions clipped at the bottom. The camera button is outside the visible viewport and absent from its accessibility hierarchy. The retained backend log records a successful attendance worker-status response; it does not establish a missing role or booking prerequisite.

Source inspection of `frontend_mobile/features/parity/attendance.tsx`, `ParityUI.tsx` and `components/OfflineBanner.tsx` confirms that the closed-scanner button is ordinary scrollable content. Camera permission is requested after the tap. The offline banner occupies space but does not remove or disable this button. No product, permission, actor, booking or provider behavior changes are required for this correction.

## Minimal correction

Base: `82887fd0c24ae0cdacf2497b1ceac4dcd6818038`. Only the iOS generated common flow in `.github/workflows/native_mobile_acceptance.yml` gains a conditional `scrollUntilVisible` before the original tap. The condition and target both use exact `^Open camera$`; scrolling is downward, bounded to 30 seconds, and centers the target. An already-visible target skips the scroll entirely.

The existing tap, QR-frame observation, their timeouts, calendar boundaries and later journeys remain unchanged. Android is byte-identical: its common/Package C and engine stages already passed on the failed published checkpoint, and the iOS reconstruction runner does not require cross-platform command parity. This change neither skips the camera interaction nor substitutes a source check for installed-device acceptance.

## Focused local verification

On the final workflow bytes, the existing phase-runner suite passed **11 tests, zero skips**, in 5.447 seconds. It reconstructs the complete common/Package C command tree and exercises ordering, permission boundaries, malformed flow rejection and process failure propagation:

```sh
/workspace/scratch/56f2a681d560/ct-venv/bin/python -m unittest discover -s frontend_mobile/scripts -p test_ios_native_acceptance.py -v
```

Four existing configuration controls passed **4 tests, zero skips**, in 0.004 seconds. From `frontend_mobile/scripts`, the command was:

```sh
/workspace/scratch/56f2a681d560/ct-venv/bin/python -m unittest -v \
  test_native_acceptance_config.NativeAcceptanceConfigurationTests.test_ios_observes_input_focus_before_typing_credentials \
  test_native_acceptance_config.NativeAcceptanceConfigurationTests.test_ios_keyboard_dismissal_avoids_hide_keyboard \
  test_native_acceptance_config.NativeAcceptanceConfigurationTests.test_ios_settles_device_authentication_enrollment_before_workspace \
  test_native_acceptance_config.NativeAcceptanceConfigurationTests.test_both_native_flows_open_the_real_admin_persona_picker
```

An exact removal comparison proved that deleting the one added conditional block restores the entire base workflow byte-for-byte. YAML parsing also confirmed that the original 42 iOS top-level commands retain their values and order inside the new 43-command flow, with the new block immediately between the unchanged clock-title wait and camera tap. The entire pre-iOS workflow and Android job remain identical. `git diff --check` passed. No test or assertion was changed.

## Evidence identities and remaining acceptance

Raw evidence remains local. Hosted artifact `15479149821` is retained under `/tmp/ct-fab57231-native-artifacts`; local control logs and receipts are under `/tmp/ct-native-camera-scroll-evidence`.

| Evidence | SHA-256 |
| --- | --- |
| Hosted iOS artifact ZIP | `e1ca18032507436aeb61fd632db8866a2d848235224a44e11f3e7a1ebc7d7f74` |
| Hosted job log | `a179adf8e09fab1a6565fab7c2614d861c8981a72f99ad5fc1790511ac023de4` |
| Failed screenshot | `62666989fe9206de3212bd9540617155c0d95a5153b0cd346668743bccfe63ce` |
| Failed hierarchy | `afcfbbf8b3e3c8452e548f643460e968711c0190c375205272600d51a32c5d47` |
| Final workflow | `23db63fb6beec49c215c2f21e21b98465fbf360dfaf3d9be135b8a95fbb568ac` |
| Workflow-only diff from base | `5c4519f1770cb78e97f808f18825ae108b7019d509ce81b1b939601b5d78cb24` |
| Eleven-control local log | `c7f0029ea38f66dc36d89cbfd1e1ea133162a93d111c62aa77a2375de6fa867c` |
| Four-control local log | `7888c0a3cf5ae37ec3df92bc8dd5ce2778f245e0dc144ab0ae044e75412f0b4a` |

The published iOS run remains failed. Its common phase stopped before the Package C/calendar continuation, and the later engine, invoice, GPS and profile QR phases were not executed. These local controls establish flow preservation only. Fresh installed iOS execution must still open the real camera, observe the original QR frame and complete every original subsequent journey. No simulator, physical-device, optical QR or provider acceptance is claimed by this patch.
