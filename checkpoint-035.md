tree e03511687a56a8725bbc0cf634569ef1978ea8cd
base 3a20cda85026d9940505b4589e3ba1231c405126
patch_from b5f60ecd6f40321664bee0034b1d6320019b4546
commit 06e7927c61488ee671e410795ea05c12d1814768
recovery: apply checkpoint-012.patch then checkpoint-019.patch to the exact Phase 3 base to restore b5f60ecd; then apply this premium-pass cumulative delta from b5f60ecd. All listed patches are in this workflow-free backup. Compare the exact product tree below.
First Wave 4 intermediate. Browser baseline observed selected Sydney pharmacy timeline showing 10 pm AEDT while manager queue used Brisbane browser time and showed 9 pm. Display now uses the pharmacy's existing resolved timezone, falls back to explicitly identified UTC and formats both overnight dates; no change to clock-out or approval data or scope. Pending lane iterations simplify wording and distinguish malformed clocks from still working, then actual paired visual and role verification. Other Wave 4 lanes staff-first kiosk and worker Web/Expo offers underway, not part of this patch. Restore from immutable Phase 3 through 012, 019 and 035.
