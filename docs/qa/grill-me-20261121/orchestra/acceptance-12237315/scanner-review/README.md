# Intermediate real-scanner companion evidence

Source `122373156634b4ba0ec309bf20a4166eef00022a`, tree
`8f92730f5f63d37a80501aabf275074606816727`.
[Run 46503024350](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46503024350)
and job `142145809813` executed the unchanged configured live-daemon test:
one passed, zero failures/errors/skips, 0.016 seconds.

The [independent review](independent-review.json) records the exact app source,
separate pinned wrapper, eight verified source/fixture hashes, twenty archive
members, nineteen verified manifest entries, actual clean/encrypted-PDF/EICAR
responses and the successful owned-container removal. The [test receipt](live-test-receipt.json)
does not create or depend on a database. This test does not establish deployed
storage/scanner configuration or current signature freshness.

The [existing Actions artifact 15419907706](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46503024350/artifacts/15419907706)
has verified ZIP SHA256
`e6ff5870e618bd3e69f01184e0314df9cad878b10a5423822d1f891f3e178bd7`.
The manifest describes that complete archive; this directory retains sanitized
review, test, source and integrity receipts, not every archive member.

Raw Docker inspection and daemon logs remain in the existing artifact and private
local review. Automatic approval review rejected republishing them because they
contain runner/network details. This evidence commit excludes raw runtime logs,
daemon configuration, host bindings and instance identifiers.
The captured pre-removal inspection describes a running container; removal is
established by the successful cleanup command and receipt, not by misreading that
inspection as a stopped post-cleanup state.
