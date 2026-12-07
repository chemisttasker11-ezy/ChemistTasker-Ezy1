# Expo pharmacist issued invoice read recovery

From the repository root, run `node frontend_mobile/scripts/fixtures/pharmacist-invoice-route/check.mjs` with the Expo, Shared Core, Vite and Web E2E Playwright dependencies installed. Set `CT_CHROMIUM_PATH` to an existing Chromium binary and `CT_PHARMACIST_INVOICE_EVIDENCE` to save screenshots. `CT_PHARMACIST_INVOICE_PORT` overrides the default 4597. `CT_PHARMACIST_INVOICE_PROFILE` can select one of `retry`, `empty`, `healthy`, `denied` or `explorer`.

Runs the actual singular and plural pharmacist Expo routes, their finance guard, issued workspace, invoice preview/back and Shared Core client against an in-memory read-only fixture. Native account, navigation shell, platform/file and unreachable editor seams are explicit; nothing is sent to a provider or persisted. `--baseline` is for the copied fixture against the pre-fix source.
