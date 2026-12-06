# Wave A exact Public Community sign-in handoff

Previous exact product source: `870013abf49f46b93fb34ffec8ee33ef64a8bb3a`.

New exact product source: `1f2d18f061a9aa4a19a6ea7b4bb2b185373bc523`.

Expected tree: `0800f792b602cdaaafe90ea2ceb197d05c3f96b1`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Production Next readback on exact /community/sign-in server redirect to canonical login. Seven local Chromium: matched branded login at 320 enlarged/390/1440, signed-out password-recovery link and explicit synthetic sign-in return, verified warm return and explicit logout, unverified warm mobile verification gate, missing destination fallback. 20 Node contracts and TypeScript/production build passed. Uses synthetic auth, no accounts, emails or other live writes. Test-only commit, one exact redirect key, not coverage of the entire onboarding journey or a redesign.
