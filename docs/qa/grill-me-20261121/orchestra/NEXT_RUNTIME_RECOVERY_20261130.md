# Next.js runtime recovery — 30 November 2026

The local Next.js 16.4.2 development server stopped with a security-update notice before the affected browser journeys could complete. Its production dependency audit identified Next.js advisories affecting versions through 16.4.4 and the `follow-redirects` sensitive-header advisory affecting 1.16.0–1.16.1. Maintainer sources include [Next.js GHSA-mfr8-8qww-v76h](https://github.com/vercel/next.js/security/advisories/GHSA-mfr8-8qww-v76h) and [follow-redirects GHSA-mrwp-f3q8-3g9p](https://github.com/follow-redirects/follow-redirects/security/advisories/GHSA-mrwp-f3q8-3g9p).

The existing supported Next.js line is pinned to 16.4.6; the lockfile resolves follow-redirects 1.16.3. No framework migration or audit suppression was introduced. `npm audit --omit=dev` then reported zero advisories, the Next TypeScript check passed, and the production build completed.

The real Chromium run passed 22 Next login/hub journeys; the one Vite-specific case is explicitly skipped in the Next run. These include status/network/CSRF failures, duplicate login prevention, account-owned storage clearing, cross-tab identity invalidation, restoration of the same account's drafts and refusal to expose another account's drafts. The existing authorized hub fixtures now explicitly include `can_post: true`, matching the server capability contract. A new negative journey grants reaction access with `can_post: false` and proves that neither the post nor comment composer is exposed and no public-content mutation is sent. Existing draft-isolation assertions remain intact.

This is Linux Chromium 158 evidence, separate from Windows appearance baselines, hosted exact-candidate checks and native browser handoff/device acceptance.

The subsequent Vite production audit found the same follow-redirects 1.16.1 advisory in its separate lockfile. npm resolved 1.16.3; only that package's version, URL and integrity entry were retained, with unrelated lockfile metadata left unchanged. The Vite dependency graph is checked independently from Next and Expo.
