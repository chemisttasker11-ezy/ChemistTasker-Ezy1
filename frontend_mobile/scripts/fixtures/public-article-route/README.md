# Public article route fixture

From the mobile package, with repository dependencies and Chromium already available, run `CT_CHROMIUM_PATH=/path/to/chromium node scripts/fixtures/public-article-route/check.mjs`. Use `CT_PUBLIC_ARTICLE_EVIDENCE=/path` for screenshots and `CT_PUBLIC_ARTICLE_CASE` for one scenario.

The fixture mounts the actual Explore, Learning, Blog, News and Article wrappers with React Native Web, replacing native navigation chrome and the backend with loopback history and an in-memory Shared Core transport. It makes no writes and aborts requests outside the local fixture.

For historical comparison, copy the original ArticleFeed and ArticleDetail modules to their respective `*.fixture-baseline.tsx` files beside them and pass `--baseline`. Do not commit the temporary comparator files.
