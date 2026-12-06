# Wave A: exact worker roster entries
This focused evidence batch verifies the two existing Expo roster entries, not two new designs or a change to business behaviour.

- Previous exact source: ed483d8a060062a3773bfcbf0405c7b306105137.
- New source: eb1b87a363e16001b387bda667ff3230021df1ff.
- Expected tree: 66a5350ad26e3126b6ad60879a11bcec23211cf4.
- Replay on the preceding [reconciled tree](../ed483d8a060062a3773bfcbf0405c7b306105137/README.md), verify the digest, apply worker-roster-wrappers.patch with git apply --index, and compare git write-tree.

Ran the production roster script harness: 13/13 tests. Two exact entry modules, /pharmacist/roster and /otherstaff/roster, invoke the real shared roster component with role-appropriate synthetic fixtures. Both wait for workspace hydration, read only the selected site, and reload the same week after failure without a write. A null site does not silently fall back or read the roster. Test mounts the route module and shared component; parent auth decisions, device visuals and OS linking are not established by this fixture. No source UI changes, live data, or installed claim. This adds two scoped exact route keys to the register.
