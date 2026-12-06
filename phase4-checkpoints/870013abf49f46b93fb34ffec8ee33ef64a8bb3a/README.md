# Phase 4 sync with verified staging fix

Previous exact product source: `88f2b9407df1249c724ba0bd20aeaf14f9fd5a02`.

New exact product source: `870013abf49f46b93fb34ffec8ee33ef64a8bb3a`.

Expected tree: `fc55613d076acb7e4926f5936a2614b18a0b3046`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Exact previous product source 88f2b940 and newly merged main d4038a56 are two ancestors of this isolated product source. The seven affected backend/configuration/ledger paths match the independently reviewed main diff byte for byte. Web, Expo, Next, Kiosk, Shared Core and workflow paths are unchanged. Exact Python source and ledger parse passed; pre-merge staging fix passed GitHub Shared Core aggregate 10/10 and Serializer at its tested head. This records inheritance of the already approved main patch, not live staging validation or new Phase 4 route or device proof.
