# Phase 4 source recovery checkpoint

- Base (verified post-Phase 3 main): `127ca2dbf2207e6ef5500ffc842bc4d1081d1de1`
- Local product commit: `771886db3a247aea825503e665f583fcd6486989`
- Expected product tree after replay: `64c3b5515b07b6de30095bdf071c5c228e0490db`
- 101 of 546 unique platform-route entries have scoped evidence. This is not a completion percentage or installed release acceptance.

The five patches together recover every tracked change from the base to the candidate. This branch holds recovery files, not a runnable app tree.

1. Verify the files with `sha256sum -c SHA256SUMS`.
2. In a clean disposable product checkout at the exact base, apply with `git apply --index /path/to/this/checkpoint/*.patch`.
3. Run `git write-tree` and compare it to the expected product tree above. The source-history file records the original first-parent sequence; replay reconstructs the tree, not the original commit IDs.

The route evidence delta records the test method and state for each scoped check; detailed local visual captures are not included in this checkpoint. Full end-to-end journeys and installed-device tests remain open. No deploy or merge is implied.
