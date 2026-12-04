# Wave 45: claim activity no longer shows an invented zero

On Expo’s organization pharmacy claim page, loading or a failed read previously displayed Pending 0 and Accepted 0. A failed read showed the technical message and two ways to repeat the same request. A successful empty read still shows zero. While loading, the page says what it is doing; a failed read offers one existing authorized same-organization Retry; access denial carries no Retry. A late read from an old organization cannot replace the current list.

Matched 320 and 390px local Chromium/RNW screenshots cover pending, 503, denial, genuine empty and known data. Keyboard Retry makes one additional scoped read and does not submit a claim. Scope replacement with a late old response was exercised. Ten scoped axe checks found no violations; Expo TypeScript passed. The read fixture uses only synthetic data and the request/invitation action itself was not exercised or changed. Installed Android/iOS and a separate independent visual review remain open.

- [320px failure before](visual/wave-45/before-failure-320.png) and [after](visual/wave-45/after-failure-320.png)
- [390px loading before](visual/wave-45/before-pending-390.png) and [after](visual/wave-45/after-pending-390.png)
- [320px assertions](visual/wave-45/checks-320.json) and [390px assertions](visual/wave-45/checks-390.json)
- [Exact source reconstruction](checkpoint-211.md)

This is a separate Phase 4 backup. No production or staging data, invitations, external providers, releases, or hosted workflows were used.
