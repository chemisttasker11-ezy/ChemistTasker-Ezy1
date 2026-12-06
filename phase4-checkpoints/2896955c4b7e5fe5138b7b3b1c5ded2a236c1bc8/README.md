# Restore worker dashboard journey acceptance locators

Previous exact product source recorded in backup: `7dad882671008f1b0fec28cd90f2ccc23d9f3309` (tree `b05d28ac0afbec564c386bcc0c6c1adee364386b`).

New exact product source: `2896955c4b7e5fe5138b7b3b1c5ded2a236c1bc8`.

Expected tree: `ae5829a994b4606e42dac06125a0ffdf5ee75b35`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

In the exact Vite preflight at 3b26e51, 104/105 priority browser tests passed, with no skips or flakes; the remaining worker dashboard fixture was looking for retired section names. Verified the approved application and discovery sections still retain their own content and navigation. Test-file-only update matches actual accessible heading names, preserves exact Interested/suggested reason and separation checks, uses keyboard activation to actual application and verifies exact route. Independent diagnostic and affected spec 3/3 passed. Do not claim the initial 105 group or broader suite was rerun green. No product, golden, role policy, new route or installed changes.
