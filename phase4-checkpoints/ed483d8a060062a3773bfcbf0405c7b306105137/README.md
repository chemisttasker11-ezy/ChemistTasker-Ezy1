# Phase 4 isolated main reconciliation

Latest Phase 4 source: `ed483d8a060062a3773bfcbf0405c7b306105137` (local merge commit).
Expected tree: `4b14a917fc3dbb65d5bf707f46b4eb934f3d6ec7`.
Source parents: previous Phase 4 `b2978093c56261547e494717f2c2f4700f23149c` and then-current GitHub main `aa8c9cf36d0d933d703366917732bc97579341d3`.

In a disposable product checkout, check out the exact aa8c9cf main commit above. Verify each manifest and apply the recovery patches with git apply --index in this order:

1. [Full Phase 4 checkpoint](../771886db3a247aea825503e665f583fcd6486989/README.md)
2. [Employment history increment](../b2978093c56261547e494717f2c2f4700f23149c/README.md)

Run git write-tree and compare to the expected tree above. The existing patches replay cleanly over aa8c9cf; there is no new patch or workflow file to archive for this integration. Source SHA records provenance, not an instruction to fetch an unpublished commit.

The reconciliation preserved all tracked frontend, public site, kiosk and shared core files byte for byte. The only incoming changes were the existing staging QA adjustments, ASGI requirement, and ASGI regression from main. Focused checks passed: 21 Expo employment/rating regressions, Expo TypeScript, Vite TypeScript, and both ASGI shutdown cases using pinned asgiref 3.12.1. This is not a full acceptance run, or a change to main, and the scoped route count stays at 101.
