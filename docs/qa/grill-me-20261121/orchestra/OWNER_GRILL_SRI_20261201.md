# Owner Grill: pinned script integrity

## Source and bounded change

Base: `cce8402e86be25ea85cbfe759a7e70e3913f6814`. The product delta adds SHA-384 `integrity` and `crossorigin="anonymous"` to the existing two script tags in `OWNER_GRILL.html`. Marked 12.0.2 and DOMPurify 3.1.6 retain their exact existing URLs and versions. No question, owner-answer identifier, DATA, localStorage, inline script, styling or other document byte changes.

Removing exactly those two attribute pairs reconstructs the original 1,403,172-byte file, SHA-256 `34b844652db211e20dab563e9e0297f5ce2bed568c16e47f16a8b7dbed044550`. The patched file is 1,403,388 bytes, SHA-256 `8e839e50f99aa72cd6a5a61cec162803f4f11043c5daa5798857ed6d9ace7ade`. An independent agent recomputed the byte identity, both script hashes and exact release-member equality read-only.

## Pinned-byte provenance

The actual CDN responses were compared byte-for-byte with independent upstream npm releases, after checking each downloaded package archive against the version metadata's published SHA-512 integrity:

| Existing CDN resource | Independent pinned upstream release member | Bytes |
| --- | --- | ---: |
| [Marked 12.0.2](https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js) | [marked-12.0.2.tgz](https://registry.npmjs.org/marked/-/marked-12.0.2.tgz): `package/marked.min.js` | 35,479 |
| [DOMPurify 3.1.6](https://cdnjs.cloudflare.com/ajax/libs/dompurify/3.1.6/purify.min.js) | [dompurify-3.1.6.tgz](https://registry.npmjs.org/dompurify/-/dompurify-3.1.6.tgz): `package/dist/purify.min.js` | 21,496 |

Exact hashes, tags and registry provenance are retained in the adjacent `owner-grill-sri/` JSON receipts. Fresh HEAD requests to both unchanged CDN URLs returned HTTP 200 and `Access-Control-Allow-Origin: *`; `cdn-cors.json` preserves those observed headers. Responses were treated as data. No version upgrade or scanner suppression is included. Browser SRI checks and cross-origin requirements follow [MDN's documented browser behavior](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Subresource_Integrity).

## Actual browser evidence

`scripts/verify_owner_grill_sri.cjs` executed **five scenarios: five passed, zero skipped**, with Chromium 143.0.7499.0 and the existing locked Playwright 1.63.0.

- Authentic pinned bytes loaded both real libraries, rendered and sanitized Markdown, accepted exactly one synthetic note through the existing UI, retained it across reload, and exported that same single note.
- With the two integrity attributes removed to reconstruct the original page, changed Marked bytes executed a harmless synthetic marker. The patched page blocked the same response, left the library undefined, and reported the browser's integrity/digest error.
- The same unprotected/blocked pair passed independently for changed DOMPurify bytes.

Each scenario used a new isolated browser context. Routing was installed before the first navigation: exact pinned script bytes or the controlled changed response were served at the unchanged CDN URLs; the existing font stylesheet received empty CSS; every other request was denied. No live owner storage or external request was used. This verifies script integrity and answer behavior, not font appearance or a live CDN availability guarantee. The runtime came from pinned `@sparticuz/chromium@143.0.0` through the normal npm registry because this environment's pre-existing Chromium wrapper lacked its binary. Only `--no-sandbox` was supplied beyond Playwright's own defaults; the package's recommended web-security-disabling flags were not used.

Reproduce with the two downloaded, provenance-checked script files named `marked-cdn.js` and `purify-cdn.js` in a resource directory:

```sh
node scripts/verify_owner_grill_sri.cjs \
  /path/to/verified-resource-directory \
  /path/to/chromium \
  /path/to/existing/frontend_web/e2e/node_modules/playwright
```

The browser executable and Playwright path arguments may be omitted when the repository's installed Playwright and its browser are already available. No browser/package binary or third-party source is committed.
