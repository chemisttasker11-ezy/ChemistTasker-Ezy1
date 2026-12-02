# Phase 3 installed native acceptance

Baseline: `3b33d6a6`, [Native Full QA](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46656051009). Both installed gates are open.

- [iOS](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46656051009/job/142672693714): Maestro 2.13.0 rejected `location: allow` before optional-location journey execution. Materialize `inuse` on iOS and preserve Android `allow`. Keep checksumming the actual generated flow and keep all existing location and downstream QR/invoice assertions. Local runner/fixture controls cannot establish installed acceptance.
- [Android](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46656051009/job/142672694258): archived hierarchy and screenshot show an opened New invoice page, a backend connection error to loopback, and no accepted-shift control. Prior ADB transport loss is confirmed; whether it removed the reverse tunnel is not. Do not relax the assertion or replay financial writes. Verify host service and device-to-host network before drawing conclusions, and treat transport recovery UX as a separate product concern.
- Physical Android/iPhone/Windows kiosk, optical QR, GPS, offline peripherals and OS-level behaviors require separate evidence. Simulator refusal for mocked GPS is not positive physical GPS verification.

## Android transport follow-up

The disposable Android runner now checks the local health endpoint, ADB readiness and the device reverse map after the engine verifier and before the invoice Maestro flow. A missing mapping can be restored once using no-rebind, then must reappear exactly once. Wrong/duplicate mapping, unreachable app-config from the device, or ADB failure stops the step. The check is a read-only HTTP GET plus a bounded test mapping repair, never a business replay. The original document, share, attendance, QR and compiled Android collector checks are untouched. Mocked controls and transition tests check failure ordering. No actual emulator result is certified by these controls.

## Combined baseline and exact-source rerun

On integration baseline `f5cd96c`, all 15 focused native controls passed: Android invoice transport, QA transition, location configuration, and profile QR. These are local harness and fixture checks. PR #281 at `59685a8` had both installed jobs running in [run 46763618756](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46763618756); that branch does not include the Phase 3 native changes and cannot certify them.

After publishing the reviewed successor, dispatch `architecture_native_full_qa.yml` on `phase3/acceptance-20261202` from a GitHub session with write access. Record the workflow head SHA, both jobs’ verified checkout identity, actual installed journey logs and diagnostic artifacts. The current terminal has no GitHub CLI session with dispatch access. Do not rerun the older PR job as a substitute, and do not conflate installed emulator/simulator evidence with physical-device acceptance.

### Owner-authorized draft QA run

[Draft QA PR #283](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/283) was opened and labelled `native-qa` at exact published commit `6c8cec4ad508867e355b7a196937bfc8fc5f5ee7`. [Run 46772231205](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46772231205) finished failed on that same commit. This records a completed failure, not a pass. Require exact checkout SHA, both installed job logs and required artifacts. No merge or deployment followed.

First exact iOS job [143088444134](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46772231205/job/143088444134) verified source identity, installed dependencies and booted the simulator, but the first configured password preference write timed out. Cleanup could not signal the process group and raised `PermissionError`, so the bounded retry did not run. The app and earlier location flow were not reached; do not infer a product or permission-flow fix from this result. Diagnostics artifact was available. Android [143088443758](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46772231205/job/143088443758) compiled, then failed at “Run Android restart, persona, deep-link and camera smoke.” The public step and failed status were reverified; detailed logs were not available and the Android cause is still unconfirmed. Do not attribute this run to the earlier loopback issue by inference.

Local follow-up limits fallback cleanup to the owned subprocess and only retries after showing that the denied process group is gone. A remaining or unverifiable process group still fails closed. Two red/green process controls reproduce the masked timeout and reject unverified cleanup. The combined 48 native configuration and Android transport controls passed locally. No change to acceptance assertions, deadlines, or actual preference readback; hosted iOS proof remains open.

### Android exact diagnostic and disposable transport correction

The detailed old job `143088443758` and exact diagnostic artifact `15554119987` identify a pre-invoice transport failure: Package C and native-engine journeys completed, including the signed-leave checkpoint. Then the host got app config HTTP 200, but the emulator probe produced no valid response and did not reach the Django route. There is no invoice journey hierarchy to infer an invoice UX or API regression from this run.

The local follow-up keeps the short fixed request's input pipe open until the existing bounded child exits. An independently reproduced real-child relay control caught the old EOF-sensitive empty response and accepts the corrected literal HTTP 200; missing/wrong mapping, failed host request, timeout, non-200 and all actual installed invoice assertions remain strict. Ten transport/workflow transition controls passed. This follow-up is not in `567ff20`, the head of [run 46786141680](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46786141680); an installed rerun on a successor is required.
