# Verify selected pharmacy and week through Validate and Publish preflight

Previous exact product source recorded in backup: `406d90428d1e72b90881743985b18471e6148e03` (tree `49c7074ef660e87e7d1b5f5b51ff38165a75896b`).

New exact product source: `fb51ad5a17b4dc80d0ee807025c01051b8c5d369`.

Expected tree: `a0ce1e66c36794fedd9238592f89063568c5cc15`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

## Exact roster revision entry
Four mounted Chromium scenarios cover the actual planner into both Validate and Publish after selecting a different pharmacy and non-default Monday; preflight errors do not masquerade as a reviewed draft. A temporarily unavailable or wrong-period receipt gives an opt-in retry of exactly the selected pharmacy and week. Denied receipt offers a working authorised dashboard, invalid week offers the actual same-pharmacy roster without a preflight request, and verified no period is not presented as reviewed or published. 35 focused roster/worker Node regressions and exact Shared Core build passed. At 320px and 140%, Publish’s whole Status/DRAFT, Assignments and Vacancies labels fit instead of splitting words. The 390px confirmed-no-period screen is byte-identical before and after this narrow reflow. Integrated API and strict client boundary audits pass. Evidence uses synthetic reads; no validation, initialization, publishing, unpublishing or provider activity or real data. Installed native date-picker/back stack, successful validation/publication and full J06 still require separate acceptance.
