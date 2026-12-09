# Expo ordinary Marketplace listing editor

Run from `frontend_mobile`:

```sh
CT_CHROMIUM_PATH=/path/to/chromium node scripts/fixtures/marketplace-editor-route/check.mjs
```

Set `CT_MARKETPLACE_EDITOR_EVIDENCE` to an optional screenshot directory.

The fixture mounts all six actual `/marketplace/new/*` Expo modules in Chromium through React Native Web. At 320 px and 140% text it checks that each step hides its editor when the options read fails, retries that same read without changing route, and routes to the actual Marketplace when new listings are closed. A linked journey enters an ordinary reference book, carries local draft data through category, details, photos and audience, and checks that review shows the same title, location and no photos. The flow stops at review.

Navigation, auth, transport, native media and device APIs are seamed. Draft reads and edits use the actual draft logic with in-memory AsyncStorage. The fixture rejects external requests and unexpected calls. It neither saves a server draft nor publishes, uploads or reads real photos. It does not verify a regulated Marketplace flow, installed-device behaviour, or full journey acceptance.
