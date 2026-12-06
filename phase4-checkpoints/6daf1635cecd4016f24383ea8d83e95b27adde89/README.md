# Public journal and news recovery

Previous exact product source recorded in backup: `de40763af8c3b0b1e4815512bf0c2016a67ba30a` (tree `7f572dc979f9635a75a1ec9db92cfdb85c823a11`).

New exact product source: `6daf1635cecd4016f24383ea8d83e95b27adde89`.

Expected tree: `b649b6d5c1116a71e29ae531514c8a4ea69deb22`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Wave B · Public blog and news recovery

- Worktree base: `df2afca4e41e00c743ba597dcdc67fd866ea78b9`.
- Source commit: `05e9fbcb94b323aaffa96586ce8719355227cac3`.
- Source tree: `4e464f659c039e123badbb0c55f1fac1c619fa5f`.
- Production-mode standalone Next.js bundled and compiled with TypeScript; loopback reader source/API only.
- Candidate Chromium **8/8**; baseline healthy Chromium **4/4**. Baseline negative probes reproduced false zero for failed filtered search and no recovery after an article service failure. Four scoped recovery WCAG axes passed (2a/2aa/2.1aa tags); focus order and visible 3px ring, 44px targets and bounded horizontal geometry at width 320 with root text 140%.
- Eight healthy before/after full-page images (four exact routes at 320 and 1440) have byte-identical SHA-256 in a matched anonymous browser; covers are deliberately synthetic. Four supplemental compact outcome-card captures. Existing branded hero, illustration/cover treatment, typesetting, header and CTA unaffected on healthy fixtures.
- No remote/staging/service contact, no live data or account, no product writes in browser or fixture, no platform parity/device/SEO crawler or whole J15 sign-off. Form retry is an HTTP GET navigation: detail audit verifies a fresh read of only the exact slug, not one backend call, since Next may render metadata separately.

| Exact route | Verified scope |
|---|---|
| `/blog` | Featured article and return, filtered temporary failure never reported as empty; keyboard retry makes exactly one fresh matching query read retaining search, topic and page; true empty and working alternate news link. |
| `/news` | Featured article and return, filtered temporary failure never reported as empty; keyboard retry makes exactly one fresh matching query read retaining search, topic and page; true empty and working alternate journal link. |
| `/blog/:slug` | Correct article/cover/section/canonical, 503 shows same-slug retry or working journal exit; true missing and wrong-kind use existing story-not-found state, not outage UI. |
| `/news/:slug` | Correct article/cover/section/canonical, 503 shows same-slug retry or working news exit; true missing and wrong-kind use existing story-not-found state, not outage UI. |

Exact integrated files match the isolated verified source. Independent visual review found no changed pixels across the eight healthy plates and confirmed the recovery hierarchy. No complete J15 or live site acceptance.
