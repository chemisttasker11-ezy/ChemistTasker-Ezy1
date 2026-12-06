# Preserve Community’s illustrated design and make sign-in identifiable

Previous exact product source recorded in backup: `c22f5e9a68b6763ec0d0d0c30b45ac8045f3478c` (tree `7cabb46edead807d6d5caea09cf4296ad25b78f5`).

New exact product source: `9119ea0dc9309dd8981d0f6f0361adee536402a3`.

Expected tree: `6f3f5310a489358a15af0cd44cf2766bca0f0623`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Public Community: exact positive loaded image + visible sign-in affordance

**Baseline**: `c8029ec88312c0eb669daaba6294c6889c568232`.
**Candidate**: `1c3ac59e34615374f7874aa0b55cab75ef8eb34f`, tree `9d4d88b8aeb1b78d143c4a55c8eae8806f4da2dd`.

**Genjutsu thesis**: the pharmacy community should feel editorial and welcoming; keep the existing illustration treatment, violet gradient cover, Outfit/Inter hierarchy and navy footing, and make the sign-in route obvious without relying on colour. No new motion, dependency, shade, copy, photograph or layout was added to product UI. The fixture's fictional editorial illustration exists only under E2E fixtures.

**Before / after**: baseline production render displayed the approved image treatment at 320px with 140% root font and 1440px, but the signed-out inline purple Sign in link failed Axe `link-in-text-block` at both widths because there was no non-colour affordance. Candidate adds a permanent underline without altering its destination or permissions. Browser Axe now detects zero scoped WCAG tag violations in both loaded main regions. The spec independently checks the underline when Axe is unavailable.

**Evidence**: both production browsers used actual Next SSR/hydration, local synthetic API, exact destination `/hubs/posts/74`, real same-origin attachment proxy, repository test PNG, decoded 640×360 geometry and accessible name, signed-out capability controls, keyboard entry and return. At both widths the full loaded hub image/brand render and directory remain pixel-identical. Each loaded conversation changes exactly 42 pixels confined to one line underneath Sign in; both text-only conversation controls also change only on that underline. See `pixel-diff.tsv`, paired PNGs, and `sign-in-before-after.png`; the latter is a crop, the PNGs are full pages. Subjective visual check: imagery remains the focal point of the editorial card and no navigation, typography, spacing, or palette was diluted by the link treatment.

**Runs**: baseline production Next + TS and shared-core builds pass; baseline Playwright 9/11 (the only two failures are that existing link issue). Candidate production Next + TS pass; candidate full signed-out Chromium 11/11 (including existing error, retry, and core navigation), scoped Axe loaded 2/2 and existing outage 1/1; existing Community node test 1/1. Both browsers blocked non-loopback traffic, WebSockets, and non-read requests. Static CSS checking is not a substitute for the recorded renders and no full accessibility audit is claimed.

**Limits**: all three routes were already scoped; no route-count or end-to-end completion credit. No signed-in controls, sign-in completion, upload, media storage/authorization, inaccessible/private uploads, external traffic, installed-device behavior or deployment was verified. The accessible attachment name comes from the author metadata supported by the existing product, not a descriptive alt generated for uploaded content.

Exact product and synthetic fixture files match the verified isolated source. This is a real loaded local illustration, not evidence of actual photography, user media, signed-in or storage behaviour. Only the sign-in link's non-colour affordance changes. No new scoped route, provider call or installed acceptance.
