# Phase 4 Wave 8 intermediate recovery — Web Hub organization groups

Source `cebde70c1afc5d5143137b4e2b334149dffe586d`, tree `a9079573f45515cdb272e7ceb2fc71c7b262518e`; parent product `6aa500981aff123660f17715f919b35bdcecfc7d`. Reconstruct from immutable Phase 3 base `3a20cda85026d9940505b4589e3ba1231c405126`, applying 012, 019, 049, 051, 052, 053, 054, 055 in a clean index.

Backend serializes organization groups in both context lists. The explicit group link now resolves the correct group kind and exact organization parent from scoped data, not from a coincident numeric ID or the first organization. A group with no matching organization keeps the group itself and cannot point to a different organization's home or management. The sidebar discriminates view kind as well as ID. Consuming the post highlight retains the owning Hub and does not reload context solely to clear the highlight. No new access, network endpoint, or write.

Pending: production build, isolated before/after role-scoped browser cases, independent visual inspection and keyboard focus cross-check; not accepted. Existing Phase 3 PR untouched; no acceptance gates or live services.
