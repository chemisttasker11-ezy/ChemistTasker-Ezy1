# Prepare native Shift Board proof without changing the pilot

Previous exact product source recorded in backup: `57b8c3e7ce1fc8f34f86ef47e400f9fd353aa480` (tree `7b6d786ceb1d34ae1104e198dbbbb9335dba143f`).

New exact product source: `005d22784c5fd3987df37104ad5f962ad981f12f`.

Expected tree: `986a8a21e8de397021f9e448439c6f74199a7e64`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

The opt-in Maestro suite opens the scoped Shift Board, submits a single selected application, stops/restarts the app, then requires readback without another application. The setup is restricted to synthetic local native test settings and a captured email backend. It logs only limited request route facts, not bodies or credentials.

The exact final source passed five real disposable Django API checks with the full migration graph: correct whole-shift submission and reopened reads, rejection of duplicate write evidence, rejection when the Board was not reopened, seed alone cannot certify a write, and refusal without opt-in. YAML validated statically. No emulator, simulator or handset executed this new flow. Existing focused pilot, workflows, main and staging remain unchanged. No merge or deployment.
