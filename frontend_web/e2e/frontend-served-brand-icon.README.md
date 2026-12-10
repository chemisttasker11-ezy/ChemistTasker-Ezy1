# ChemistTasker tab icon: local production verification

The browser-tab icon uses the existing bottle/check mark, not a new
wordmark. The SVG bytes are identical to the checked original-art trace at
`a10b580` in both apps (provenance documented by `43442cc`, traced from
`public/assets/official-logo.png`). The ICO is that same SVG rasterized
with the Next app's existing Sharp dependency and fit without stretching
onto transparent 16px and 32px squares. No existing page artwork changed.

Both applications serve identical icon bytes because a single-origin gateway
can serve a Vite document while resolving public assets in Next. The primary
URL includes a digest of the file contents; the linked ICO URL includes
its own digest while allowing browsers to find conventional `/favicon.ico`.
If replacing either asset, update both copies and its linked digest. This
does not change cache rules for unrelated assets.

1. Build Vite production from `frontend_web` with `VITE_API_URL=/api/v1`
   and `VITE_PUBLIC_SITE_URL=http://127.0.0.1:5491`. Serve with
   `vite preview --host 127.0.0.1 --port 5492 --strictPort`.
2. Build Next from `frontend_web/landing_next` with
   `DASHBOARD_INTERNAL_URL=http://127.0.0.1:5492`,
   `DASHBOARD_PUBLIC_URL=http://127.0.0.1:5491`,
   `PLATFORM_API_URL=http://127.0.0.1:5493` and `NEXT_TELEMETRY_DISABLED=1`.
   Copy `.next/static` and `public` to the standalone app, and serve it
   on `127.0.0.1:5491` using the same loopback configuration. No backend or
   account is needed; the public visual fixture blocks API and remote calls.
3. From `frontend_web/e2e`, run
   `CT_RUN_SERVED_BRAND_ICON=1 npx playwright test frontend-served-brand-icon.spec.mjs --workers=1`.
   Use `CT_BRAND_ICON_BASELINE=1` only on the old build to verify the
   missing Next icon and the previously referenced larger Vite PNG.
   Optionally set `CT_BRAND_ICON_EVIDENCE_DIR` for matched Home and Pricing
   screenshots at both widths.

These are built HTTP/metadata and browser checks, not live staging,
production or native icon acceptance.
