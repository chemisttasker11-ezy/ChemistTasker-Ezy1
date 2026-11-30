# Ordinary marketplace publication and price edits — 30 November 2026

## Requirements and scope

Implementation: `ffb86637` on the ratings/recovery continuation chain. This implements GM21-Q07 (answer 303), GM21-Q08 (304) and GM21-Q17 (313): explicit submission publishes ordinary goods immediately; safely processed photos become visible without an approval queue; sellers may change prices before acceptance.

The older September marketplace handovers describe a pre-publication review queue. Those specific instructions are superseded by the committed owner answers. Private drafts, current verified seller ownership, category eligibility, the separate private ethical marketplace, report controls, hide/reject controls, and release flags are retained.

## Behavior

- The ordinary submit action publishes eligible goods immediately, including categories with the historical `requires_review` flag. Legacy pending listings can be explicitly submitted by the current seller. Publication still requires both master writes and new-listing flags.
- Uploads become publicly visible only through the processed JPEG derivative and only while their listing is public. The image byte-size, count and raster checks remain; the 20-million-pixel check now runs before resizing. Hidden/rejected images and private/hidden listings remain unavailable to anonymous readers. Historical pending image records are not silently rewritten.
- A published listing permits an amount-only change while available and without an active reservation. The common actor/listing transaction locks serialize this with acceptance; a reserved or completed listing refuses further edits. Version conflicts remain explicit. Pharmacy identity, title, category, mode and other published content cannot be rewritten through the price exception.
- Next and Expo expose the price edit and “Publish listing” action. A price draft survives same-account background reloads, retains the version originally edited and sends at most one request per in-flight click. Scope/account changes unmount the editor and suppress stale completion follow-up.
- Dashboard rows now carry `mode` and `amount` for the shared typed client. Price updates append a safe audit record. No GST, payment, fee or free-item limit was introduced.

## Light Senior verification

| Check | Result |
| --- | --- |
| Complete ordinary marketplace suite on real PostgreSQL | 71 passed, zero skipped/errors/failures; 36.337 seconds |
| New backend acceptance within that suite | 8 passed, including real price-edit/acceptance concurrency |
| Native marketplace suites | 60 passed, including four new price editor behavior cases |
| Next actual listing wizard contracts | 14 passed |
| Shared TypeScript and build | Passed |
| Full Next TypeScript | Passed |
| Full mobile TypeScript | Passed |
| Python compile and whitespace checks | Passed |

The successful backend run tested the final implementation tree before it was committed as `ffb86637`; no product or test source changed after that successful run. The integration lane still owns the cumulative immutable-candidate gate.

Portable commands:

```sh
python scripts/run-disposable-postgres.py --postgres-bin /path/to/postgres/bin \
  -- test marketplace --noinput -v2
cd shared-core
npm ci
npm run build
npm run typecheck
cd ../frontend_web/landing_next
npm ci
npm run typecheck
node --test features/marketplace/m4Review.test.mjs
cd ../../frontend_mobile
npm ci
npx tsc --noEmit
node --test scripts/m4-marketplace-review.test.cjs scripts/m4-marketplace-step-races.test.cjs \
  scripts/marketplace-new-listings-closed.test.cjs scripts/marketplace-parity.test.cjs \
  scripts/marketplace-price.test.cjs features/parity/marketplaceReplay.test.mjs \
  features/parity/marketplaceReviewAccountRace.test.mjs features/parity/marketplaceReviewSubmission.test.mjs
```

The local execution reused pinned installed dependencies and pointed each lane's `@chemisttasker/shared-core` package at its own rebuilt shared package; it did not modify another lane's dependencies. `NODE_PATH` was unset for client commands. PostgreSQL used the integration lane's synthetic runner and normal migrations.

## Preserved failed-run explanation

The first backend attempt ran 71 tests with three errors: the new streaming-image test directly called `FileResponse.close()`, which emitted Django's request-finished signal inside `TestCase` and closed its PostgreSQL transaction. The next two tests inherited that unusable connection. Consuming the real streaming response through Django's test-client iterator corrected the fixture; JPEG bytes are positively asserted. No production error was suppressed.

Initial Next/mobile typechecks found stale installed shared declarations without the new fields. Rebuilding and resolving the lane's actual shared package fixed the environment, with no widened casts. One Next wizard test still expected the old “Listing submitted” title; it now asserts the published title. The original failed logs remain supplemental evidence.

## Remaining acceptance

Receiving-manager transfer authority and the broader marketplace notification catalogue are separate follow-on slices. This record does not claim visual approval, physical-device acceptance, release-flag activation or complete A+B acceptance. Historical image moderation states and the larger owner-answer trace remain intact.
