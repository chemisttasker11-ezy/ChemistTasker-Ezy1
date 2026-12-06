# Keep Expo attendance decisions closed until scoped evidence is confirmed

Previous exact product source recorded in backup: `bedf53e035d8b7f2902379c2b1769bc9ed885f96` (tree `ff0ae44a62a0404f4e2a4f9ea94d4d6316abde86`).

New exact product source: `3aef3b10ae08e61d536325c9cf69eb2ec0a80343`.

Expected tree: `2e233f1ae1b0d5178e3d89bbe0315f94df300a8b`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Exact candidate local RNW fixture passed 22/22, including actual list→detail→decision at 320 and 390, selected Sydney pharmacy-local timeline, separated access/confirmed missing/temporary cases, rejected held/malformed or other pharmacy evidence, read-only retry and safe returns. Expo TypeScript and 63 exact focused Node tests passed, including true held queue/timeline reads and scope/unmount. Backend view contract checked read-only: queue provides provisional_id/session_id; timeline includes numeric session/pharmacy, timezone and event list. Review uses current selected queue rather than stale URL metadata, and a decision cannot be available before scoped evidence. Existing workflow reason/clock-out and backend permissions unchanged. Actual local compact frames show complete time tiles and calm recovery. No live evidence or write, real permission acceptance, installed device or completed whole J07.
