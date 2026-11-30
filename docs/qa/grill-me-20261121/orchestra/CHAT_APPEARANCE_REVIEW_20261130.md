# Chat appearance review — 30 November 2026

Mode: Light Senior Review of the four previously failing Windows chat captures.

**Disposition: the four intentional chat reference changes are reviewed and accepted for regression comparison.** This is an engineering visual review, not owner release sign-off, physical-device acceptance, or a claim that the next hosted run has passed.

## Evidence examined

- Candidate `30facc8bf663f983959ac373a7c3810d45ff3473` and immutable approved-main reference `25ef200f0c32b2b6fc764a4d05a648b604038794`.
- [Windows job 141421864759](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46286993233/job/141421864759), artifact `15320274528` (`vite-appearance-artifacts`).
- Actual full-size screenshots, expected screenshots and pixel-difference images in light/dark mode at 390 and 1440 pixels. A side-by-side detail comparison was also inspected. The artifact and each selected image's SHA-256 are in `frontend_web/e2e/reviewed-appearance/chat-20261130/manifest.json`.
- Implementation and previous source diagnosis in `CI_CONTINUATION_20261130.md`: distinct action keys make the notification and safety controls appear; the 768px breakpoint and narrow-avatar repair preserve usable chat controls.

## Assessment

At 390px the notification bell and safety shield are now present beside the pin. The title remains legible, controls remain inside the header, and the less important member-count subtitle uses the existing ellipsis. Message content and the composer retain their layout. At 1440px the additional list notification control moves the list search/filter rows by six pixels; the row titles, filters, message content and composer remain readable and separated. The corresponding light/dark differences represent the same controls and spacing, not hidden data or missing content.

The full-size dark screenshot also retains pre-existing low contrast in the global top bar. That unchanged main-reference styling is outside this four-difference approval and is not described as newly approved accessibility compliance.

## Narrow reference update

The original immutable-main capture still runs and is uploaded unchanged. A separate script then applies **only these four reviewed, checksum-bound PNGs** before normal candidate comparison. The other 20 references remain the independently captured main references. No tolerance, date mask, viewport, skipped test, readiness condition or screenshot assertion is loosened. The normal comparison still requires `maxDiffPixels: 0` for chat. Future visual changes therefore fail against the reviewed image.

`scripts/apply-reviewed-chat-appearance.mjs` refuses extra screenshot names, an unexpected provenance record, a changed image hash, or a missing original reference. It does not capture current candidate output and cannot automatically approve a changed page. The immutable Windows artifacts are committed so a new workspace can reproduce this reference step without relying on an expired Actions download.

Hosted Windows comparison on the newly integrated head remains required. Linux functional browser passes do not replace that rasterization check.
