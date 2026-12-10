# Public recovery production-mode browser evidence

This local check exercises three real Next App Router recovery paths: the
public group's error segment, the application error segment, and the global
document when a client component mounted by the root layout throws. It uses
test-only fault fixtures in a disposable worktree. Never add these fault
fixtures to the product or deploy the instrumented build.

1. Add a dynamic server page at `landing_next/app/(public)/ct-test-public-recovery/page.tsx` and another at
   `landing_next/app/ct-test-app-recovery/page.tsx` in the disposable worktree.
   The first fetches `http://127.0.0.1:5414/public`; the second fetches
   `http://127.0.0.1:5414/app`. Use `cache: 'no-store'` and
   `export const dynamic = 'force-dynamic'`. Throw
   `new Error('Synthetic recovery marker: do not render')` on a non-OK response;
   on success render a level-one heading named “Recovery fixture loaded”.
   The public fixture should use a section because the real public layout
   already contains a main landmark.
2. In the disposable layout, mount a client-only probe directly inside the
   root body, outside `SessionProvider`. In an effect, check that the current
   pathname is `/ct-test-app-recovery` and the synthetic session-storage key
   `ct:test-root-error` is set. If both are true, set component state so its
   next render throws the same synthetic marker. Do not change provider
   behavior or add a runtime injection flag.
3. Build the isolated Next app with both `PLATFORM_API_URL` and `HUB_API_URL`
   set to `http://127.0.0.1:5414` and `NEXT_TELEMETRY_DISABLED=1`.
   Copy `.next/static` and `public` to the standalone app alongside
   `server.js`; start it with `HOSTNAME=127.0.0.1 PORT=5413` and those same
   loopback API settings. Do not attach it to an exposed interface.
4. From `frontend_web/e2e`, run
   `CT_RUN_PUBLIC_GENERAL_RECOVERY=1 npx playwright test frontend-public-general-recovery.spec.mjs --workers=1`.
   Optionally set `CT_AXE_SCRIPT` to local axe-core and
   `CT_GENERAL_RECOVERY_EVIDENCE_DIR` to collect frames.

The test refuses browser requests off loopback and refuses non-read requests
at both the browser and synthetic API boundaries. It verifies the current URL
and query survive a fresh retry, only the intended read repeats, the public
navigation survives a segment failure, and the global document works without
the failed root provider. It verifies visible keyboard focus, hidden raw
exception text, one main landmark, action size, 320px at 200% text and the
desktop layout. No customer records, writes or real service dependencies are
used. This is a scoped boundary check, not full public journey acceptance.
