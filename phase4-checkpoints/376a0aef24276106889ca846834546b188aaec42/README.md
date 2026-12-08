# Phase 4 W215: restore account-scoped and app-lock verification

Source `376a0aef24276106889ca846834546b188aaec42`, tree `c11c852eb1582053b77178d6957d8cdaf21f7fb6`; parent `6ca8ee87ecdda6e0bd14614ccd2eddba88e5b81c`, tree `4f944704c1d69d21252eb51ff538d56139b1a3c7`. Recovery patch replayed exactly.

The broader script sweep passed 1,670 of 1,676 cases (nine recovered). With Node's host-global package search disabled and NODE_PATH unset, all project dependencies are still required and the sweep passed **1,672 of 1,676, zero skips**. The two extra passes did not change a verifier or dependency: an image utility from the computer's global runtime was leaking into the project and temporary fixture resolution. Both original dependency assertions passed in project-isolated resolution.

Six test files are the only diff. The updated tests exercise the real app-lock settings load and authenticated change, cancelled authentication, disabled Web controls, guarded roster date routing, valid other-staff payment with the real profile gate, Rewards after identity confirmation, and public-profile pagination with a held first page across account change. The real Explorer browser fixture also passed outage → same-page keyboard retry → public board → matching shift detail at 390 px and at 320 px with simulated 140% text. Local synthetic transport, no external requests. No new scoped routes.

Four remaining cases concern the ordinary sign-in return contract, the public Explore route guard, account-change invalidation of public content, and the timesheet selector. They still need current behavior verified, not a blanket update of the test expectations. W214 Android and iOS bundle evidence is unaffected by this test-only delta. No real phone, provider, merge or deployment.
