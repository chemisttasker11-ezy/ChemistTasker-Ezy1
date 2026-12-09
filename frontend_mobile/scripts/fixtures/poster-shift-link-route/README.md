# Poster shift detail route recovery

The fixture mounts the real Expo owner, organisation and delegated administrator shift detail wrappers in Chromium with React Native Web, plus their real Shift Centre exits. It blocks external browser requests and uses a local synthetic session and GET-only responses. The `/admin` dashboard destination is checked as a route, not re-mounted with its unrelated services. This is scoped browser evidence, not native acceptance or a whole booking journey.

From the repository root with the existing Web, E2E and Expo dependencies installed:

```sh
CT_CHROMIUM_PATH=/path/to/chromium \
  CT_POSTER_LINK_EVIDENCE=/tmp/poster-shift-link-evidence \
  node frontend_mobile/scripts/fixtures/poster-shift-link-route/check.mjs
```

`CT_CHROMIUM_PATH` can be omitted to use Playwright's installed browser. Optionally choose an unused local `CT_POSTER_LINK_PORT` and use `CT_POSTER_LINK_CASE` to repeat one named case. `--baseline` is for the parent product code with the same fixture; it records the original invalid-link dead end, retry on denied reads, and one healthy visual match.


## Shift Centre continuation

Run `node frontend_mobile/scripts/fixtures/poster-shift-link-route/check-centre.mjs` with the same dependencies. Set `CT_POSTER_CENTRE_PERSONA=owner`, `organization`, or `admin` to repeat one actual wrapper in a dedicated browser process. This starts at an existing detail recovery link and opens the corresponding real Shift Centre. It checks the scoped Active list, a pending/confirmed empty read, and a temporary list retry. Only synthetic authenticated GET responses are allowed. No dashboard is mounted, and no posting, booking, native system, or provider action is performed.
