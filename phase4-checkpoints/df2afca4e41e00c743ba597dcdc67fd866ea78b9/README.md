# Wave B kiosk PIN setup keyboard focus

Previous exact product source recorded in backup: `3c78570b1cb3e9003a109ce0beb65695e7fd8928` (tree `bd662ced0612a85d99e10d03f2cc5cf3bfb858ce`).

New exact product source: `df2afca4e41e00c743ba597dcdc67fd866ea78b9`.

Expected tree: `e6c3580772c9a8ab9d2e5b677bae37b28daf3144`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Exact browser kiosk /kiosk.html and Vite /kiosk staff setup. Baseline prevented real Tab focus despite showing a new keypad target; candidate moves real focus with native Tab/Shift+Tab and explicit Enter, Back returns to ID. Compact hints fit 320/150% without changing labels, keypad, clock, setup or allowed operations. Real browser tests intercepted only exact synthetic local status, QR and CSRF endpoints, no submission or attendance operation. Strict dedicated 2/2, default Vite 2/2, baseline diagnostic 2/2 reproduces, and 38 adjacent ready/recovery checks on identical product. Two scoped Axe zero. Matched standard staff controls byte-identical at 320 and 1280, independent GO for final product (fixture-only revision thereafter). No increase, Windows install, QR hardware or real actions.
