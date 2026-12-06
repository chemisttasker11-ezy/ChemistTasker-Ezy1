# Wave A mobile My Hours access and recovery

Previous exact product source: `8ed4779bf31fc27c20a7c6d8976810e6d9a9e07f`.

New exact product source: `70b082f5670f8af6f226bfa21255ca019071cd39`.

Expected tree: `ed0660b5c27f66fd50e3178bbb375284aee15212`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Exact Expo /my-hours with a synthetic signed-in worker. Confirmed that an access denial clears cached cards and actions, while transient errors keep only the last checked cards with explicit wording. Earlier-page retry uses the same cursor. A changed account, unconfirmed site, or unavailable returned row cannot retain stale actions for the viewed item; same-row return does not reset the existing page. Reviewed matched 320- and 390-px visual pairs: large text no longer clips the pharmacy or actions. Exact lane fe54673f1c1fb339cd7265d0fc421283671041a8 tree preserved on integration. Re-run: 42 focused Node checks, Expo TypeScript, 12 hermetic RNW cases and 3 recorded matched baseline controls. The read paths and UI scopes are changed, not the existing submit endpoint or policy. No live operations or installed-device proof.
