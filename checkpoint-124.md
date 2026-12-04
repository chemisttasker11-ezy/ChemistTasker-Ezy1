# Phase 4 checkpoint 124 — reviewed recovery refinements and preserved tests

Exact parent b324703d58d50e7294df0d44bc93236f25de5bde / tree 8db34531d9ebd16a1a58031d8c606c564d66c8c4; current source a8a796a8bab3869ac8c986772e7bdbbf286dc9f5 / tree 91f0a5ab790b027d486c04d5f8282d22e910764b.

- Expo a895d503ffbad90cb2782ec90184bbee7d6b63ff fixes independently observed 320px/130% truncation with canonical wrap actions and preserves keyboard location on a read-only retry, without changing healthy Refresh. Exact 15 synthetic RNW Chromium, 7 scoped axe and Expo TypeScript passed; installed/editor field focus still distinct.
- Web 1a8ed55c706b967482069c3259f6e1725899cf71 scopes narrow action bounds and sends keyboard focus to the existing heading before the button unmounts. Latest exact rerun pending. Root paired 11 mounted tests passed directly; Shared Core fake API fixture now supplies canonical response identity.
- Invoice follows committed account/workspace scope and clears old consent/revision on loss of freshness. Exact isolated follow-ups 932d34cf, ab51abe2, ecd54f6e and d410a023; stale direct access and focus/heading review corrections. Held site reply did not leak into selected scope and old approval never resumes automatically in the synthetic browser. Exact after-UI correctness rerun pending.
- User's visual direction correction now governs all next visual decisions. Keep these behavior/permission improvements, independently reassess aesthetic quality, and compare original/current/refined Owner Dashboard, Worker Dashboard and Hub. This checkpoint is functional preservation, not aesthetic sign-off.

Diff check passed. Recover via authenticated chain through checkpoint 123 then checkpoint-124.patch (SHA-256 22eae530157de8e5207883fa8f94b7beed67935109cc9371b8055f26fd5e7a68). No hosted gates, Phase 3 writes, deployment or live operations.
