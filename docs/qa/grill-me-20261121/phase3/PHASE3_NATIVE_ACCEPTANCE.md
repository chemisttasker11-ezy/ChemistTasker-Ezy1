# Phase 3 installed native acceptance

Baseline: `3b33d6a6`, [Native Full QA](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46656051009). Both installed gates are open.

- [iOS](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46656051009/job/142672693714): Maestro 2.13.0 rejected `location: allow` before optional-location journey execution. Materialize `inuse` on iOS and preserve Android `allow`. Keep checksumming the actual generated flow and keep all existing location and downstream QR/invoice assertions. Local runner/fixture controls cannot establish installed acceptance.
- [Android](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46656051009/job/142672694258): archived hierarchy and screenshot show an opened New invoice page, a backend connection error to loopback, and no accepted-shift control. Prior ADB transport loss is confirmed; whether it removed the reverse tunnel is not. Do not relax the assertion or replay financial writes. Verify host service and device-to-host network before drawing conclusions, and treat transport recovery UX as a separate product concern.
- Physical Android/iPhone/Windows kiosk, optical QR, GPS, offline peripherals and OS-level behaviors require separate evidence. Simulator refusal for mocked GPS is not positive physical GPS verification.
