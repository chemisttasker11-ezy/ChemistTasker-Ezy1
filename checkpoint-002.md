base 3a20cda85026d9940505b4589e3ba1231c405126
commit 127fd87726fc55b9b1b59f2a1e50047f6c88ed32
tree 9d6361cc71b29f2700b263a1ddf5b9f24eed99d7
Cumulative patch against frozen PR #287. J04 adds coverage for the verified existing settings destinations, filtered and read-only exclusion, keyboard activation/return and failed list recovery. Native mounted fixture 29 passed on changed board/scope wiring; installed device work and Chromium journey test are separate. No remote gates or application PR. No new dependencies. To recover, apply the single patch to the base and verify the tree.
