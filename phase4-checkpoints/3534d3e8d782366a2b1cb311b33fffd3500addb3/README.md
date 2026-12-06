# Verify connected recovery across leave, shifts, sign-in and kiosk

Previous exact product source recorded in backup: `f2b7fee092929dd3cccdb40193eb2a0117b67c4c` (tree `d336a5d082dcc2f8e1ceaeef7648d3e23cbe5672`).

New exact product source: `3534d3e8d782366a2b1cb311b33fffd3500addb3`.

Expected tree: `4e2dfb9e0eed8f648c5c30c7d66a4dbbebbe7556`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Wave 102 Genjutsu Cast: scoped design review

GO for the scoped Board change, not the entire surface. Independent reviewer applied Genjutsu Cast to compare actual healthy and recovery states: the UI should keep its ChemistTasker character while making the right next action unmistakable. At 320 default, 320 with 200% simulated RNW text, and 390 default, three healthy Board states were pixel-identical; intentional changes on matched recovery states stayed inside their content panels. The existing violet, typography, shell and hierarchy remain; the error, default empty and filtered empty have distinguishable actions. Keyboard Tab reached the visible focus ring. CTA contrast was 9.21:1, body 9.16:1, heading 18.18:1. Target sizes were 87×44, 139×58 and 191×58 respectively with no horizontal document overflow. The previously truncated header title/subtitle at 320 and 200% still occurs equally on the baseline; record as a follow-up, not a full accessibility pass. The matched 390×850 Next invalid-link image was also pixel-identical to preflight. No device accessibility, performance or reduced-motion acceptance beyond the scoped browser setup.

This batch is bounded local verification and one Expo board recovery correction. No live data, policy/architecture changes, main merge or deployment. A verified route is not an accepted full journey.

# Wave 102 Web J06: same leave request, explicit cover and roster review

Commit 41b0087662d60e7edcf443e31975c83d5e96a826 from exact parent f2b7fee. Test-only production Vite fixture, Chromium 153: 14/14 in clean run across connected leave, balances, rules and organisation publication recovery. In the new NEEDS_COVER scenario an owner viewing from Perth sees the exact Brisbane pharmacy-local 11 am to 1 pm window. Approval records the staffing decision without creating cover. A separate explicit action sends exactly one request for the original assignment with eligible audience/rate and prepares an unpublished position; the review opens the correct pharmacy and same roster slot, shown hidden from workers. No publication, notification or redundant submission in that connected case. KEEP still verifies no outside-cover action and the worker sees updated leave approval and balance. Separate adjacent lost-reply coverage passes, not a claim that this worker journey includes actual publication or a live booking. Production source unchanged.

# Wave 102 Expo: Public Shift Board recovery

Commit eac58a5bb0d87193f9e6692e0f5a29af139fdb0e from exact parent f2b7fee. Actual Expo route modules in React Native Web with synthetic isolated session and Shared Core transport, Chromium 153: four browser profiles passed; TypeScript passed. The default empty Board has a direct Refresh and does not claim there are active filters. Filtered empty has one Clear filters action and preserves its organisation. Refresh/Retry keep page 1 and the same query; timeout/error and invalid response are distinct from a confirmed empty list. The scope guard ignored a held old response. Existing public share → Login → worker detail and denied link → Board still pass. Related Node checks were 18/19 on identical parent and candidate, with the same unrelated mocked FinanceWorkspace null selector failure in each. No new route count, installed handset, provider, backend or live data proof.

# Wave 102 Public J01: expired link to fresh request and sign-in

Commit bd68956a8b38cb858d2f825568ffbc14ea973607, exact parent f2b7fee. Test-only: brand, user interface, auth implementation and policies unchanged. Built Next production with TypeScript and ran standalone at loopback through its actual same-origin proxy. Chromium 153: **4/4** Next cases. At 320px the real expired-link recovery is keyboard-operable and opens a token-free form with no Referer on the document request. First manually submitted fixture request receives a 503, keeps the email and reports the error. Second manual request sends only the same synthetic email via the proxy, no token in the body/referrer or authorization header; the real app gives generic success with no account disclosure. Keyboard Back to sign in opens the actual login. No password confirmation in this invalid-link case, no real email or account, backend or hosted release acceptance. Vite counterparts were not rerun in this lane. Already tracked routes; no count increase.

The matched 390×850 invalid-link screenshot was pixel-identical to the existing production preflight capture.

# Wave 102 Kiosk: unattended receipt and retained pending captures

Commit bba7576a2100b3f9ed400c47a04393a889954bf8 from parent f2b7fee. Exact local standalone renderer with synthetic Tauri bridge, Chromium 153: 2/2 connected scenarios passed at 1280 and 640 with enlarged text. The unattended break-end receipt clears staff name, ID and PIN, and focus returns to the blank identifier. The confirmation stays disabled while the form is empty. No extra capture or automatic upload. An explicitly authenticated manager still sees and retries both same queued IDs; mocked readback confirms those IDs. Verification only; production renderer, native bridge and installed MSI untouched. No live attendance.
