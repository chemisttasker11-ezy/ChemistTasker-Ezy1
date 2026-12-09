# Native J04: Shift Board application (not a profile QR)

This is an opt-in test fixture and Maestro flow. It does not modify any workflow, and it is not part of the already-running mobile pilot. Host contract results do not certify the simulator UI.

## Run when a fresh isolated native candidate is approved

1. Reuse `Native Mobile Acceptance`’s disposable native backend, seeded `native-smoke@example.test` verified pharmacist, compiled simulator app, local addresses, captured email and existing egress guard. Add these settings **only** to its generated `core.native_smoke_settings`:
   ```python
   NATIVE_SHIFT_BOARD_ACCEPTANCE = True
   MIDDLEWARE = [*MIDDLEWARE, 'testing.native_shift_board_fixture.NativeShiftBoardAcceptanceMiddleware']
   ```
2. First complete any earlier test that relies on its unmodified booking baseline (e.g. Package C). With the same verified pharmacist signed in, run the commands below from the repository root for each independent Android or iOS runner. Do not run twice against the same database. If collecting failure evidence, attach the local receipt and test screenshot artifacts rather than changing the verification criteria.

   ```sh
   python backend/manage.py shell -c 'from testing.native_shift_board_fixture import seed_native_shift_board; seed_native_shift_board()'
   maestro --device "$DEVICE_ID" test /tmp/native-j04-shift-board-application.yaml
   python backend/manage.py shell -c 'from testing.native_shift_board_fixture import verify_native_shift_board; verify_native_shift_board()'
   ```

The fixture creates one published target in a synthetic organisation and one out-of-scope decoy. Maestro must start at the actual organisation-filtered Public Shift Board, open the listed shift, and submit the whole-shift interest once. After stopping and launching the app, it returns through the Board and requires `Applied` with no new Apply control. The backend verifier requires one canonical 201 application POST, one exact persisted interest for the synthetic actor, fresh Board/detail/interest requests after submission, and no new booking, offer, or financial change. No credential, request body or token is written by the log middleware. The fixture need not change normal app or staging behavior.
