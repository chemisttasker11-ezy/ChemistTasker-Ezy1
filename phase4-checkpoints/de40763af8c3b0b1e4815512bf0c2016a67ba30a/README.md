# Desktop kiosk pairing recovery

Previous exact product source recorded in backup: `f56a3b6171fea6085f577aeda8ae4bfd1028af86` (tree `09ccab760437f0f743e79644abed64398356cb12`).

New exact product source: `de40763af8c3b0b1e4815512bf0c2016a67ba30a`.

Expected tree: `7f572dc979f9635a75a1ec9db92cfdb85c823a11`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Kiosk desktop setup recovery (renderer only)

- Source: `86639afba2f784a77956ba8b3aeea18f9d3e4f8a`, tree `806a25255348a820e041b8494b072c923f104d71`; previous source `df2afca4e41e00c743ba597dcdc67fd866ea78b9`. Scope: existing kiosk route's installed-app renderer surface (`/kiosk.html`); no coverage increment.
- Built production renderer bound to fresh loopback fixtures; Playwright Chromium 14/14 (6 new pairing-specific, 6 nearby startup, 2 browser PIN focus controls). Kiosk-scoped TypeScript and renderer production build passed. 10 Axe WCAG A/AA scans passed: healthy, code rejected, confirmed, attendance arrival, and unconfirmed at both 320px/125% and 1280px. No horizontal overflow on changed test states.
- Baseline healthy 2/2. Both original rejected-code scenarios attempted the pending bridge operation twice after a duplicate form submit; both original generic rejection cases exposed the raw synthetic native diagnostic. Candidate blocks duplicate submission, guides rejected/incorrect-terminal code to fresh owner QR without resubmitting unchanged rejected code, retains fields, and retries an unknown result using exactly the same local bridge inputs. Both code branches are explicitly simulated using the current server response envelopes. The staff view only appears after positive synthetic confirmation and pressing Open attendance terminal. QR and focused instruction both in viewport after using keyboard recovery, and the success action gets focus. Only the same existing Tauri command names and argument values are used. No API browser requests; no attendance writes.
- Visual held under paired healthy snapshots. Compact initial healthy is byte-identical. 1280px healthy diff is 1,845 pixels within the single step-one heading text region (new semantic heading tracks under the existing app stylesheet), with no broader layout/color/image delta. Recovery uses the existing brand colors, visible headings and wrapped copy. See final screenshots alongside baseline.
- Native bridge is an injected fixture. No real registration, credentials, QR redemption, attendance action, actual device, deployment, backend write or Windows installer evidence.

Independent visual GO on the exact source. The integrated files match the verified source byte-for-byte. Existing renderer route only, not an installed Windows check.
