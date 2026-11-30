# Real scanner companion — 2dda5d15

[Run 46512674610](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512674610), job `142179874150`, passed the unchanged real test `chat.test_attachment_security.ClamdProtocolTests.test_live_scanner_when_explicitly_configured`: **one passed, zero skipped/failed/errors**, in 0.014 seconds. No database was created. This closes the explicitly separate live-scanner test for candidate `2dda5d155c578cf191db422968598e6308ef23d8`, tree `038830417a93d107b3c5e063c14e0e1a8b9fe032`.

The isolated workflow wrapper is commit `bb73f782e72eb72bf13d6169bca7dcfa7809bcc2`. Independent comparison with its predecessor found exactly five changed source/tree/checkout/branch/artifact pins; all executable run blocks, fixtures, daemon settings, assertions and cleanup remain unchanged. Independent Git fetch confirmed the published wrapper tree.

Artifact `15422973708` ZIP SHA256 is `22570de89a3e140de0ccf1d1e924938a5b1621eff811acc1311b6207539dc1a9`. All nineteen manifest entries were independently checked against the downloaded twenty-file archive. All eight source/test/fixture hashes match the candidate's actual Git blobs, and source identity, tree and clean status remain unchanged after execution.

The real pinned ClamAV 1.4.6 daemon accepted the clean PDF and rejected both the encrypted PDF and harmless EICAR test signature. It was isolated to host loopback; three bundled definition databases passed signature verification. The retained container inspection was captured while running immediately before cleanup. The owned-container removal step succeeded; its command result was independently checked in the original artifact.

**Scope limit:** the pinned daily database is version 28184, dated 15 November 2026. The actual older-than-seven-days warning is retained. This proves a reproducible real protocol path, not current definition freshness, deployed scanner configuration, real private-storage behavior or production readiness.

`independent-review.json` retains sanitized source, wrapper, artifact, manifest, scanner and cleanup results. The source receipts, test receipt and integrity manifest are included here. The manifest describes the complete original archive, not a claim that every member is copied into this directory.

[Existing Actions artifact 15422973708](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512674610/artifacts/15422973708) retains the original detailed evidence. Automatic approval review rejected republishing raw Docker inspection and daemon logs because they disclose runner/network details. This evidence commit excludes raw runtime logs, daemon configuration, host bindings and instance identifiers; its sanitized findings and hashes preserve the reviewed outcome.
