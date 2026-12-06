# Kiosk can clear details without replaying uncertain attendance

Previous exact product source recorded in backup: `2f0b6970096fafd5c2edcccefaf5ac8a47657bfd` (tree `2fc688b9a6a8ee4686563a9e54dc22a28fbb8adf`).

New exact product source: `3b26e51cac964228c4264e451ee42720dda6260e`.

Expected tree: `46ddb59c942d8a401cfa604c0ceb0a6b760a01dc`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Kiosk staff exit after an unconfirmed capture (renderer)
- Baseline: `0c26006777cc8739f23d657441dcef8f1ab81f2b`. Exact candidate: `7437d6bc8fc8c803d7bda302ab5a74699a199f2c`, tree `1a2e1494eab3d9f0d834b8653db49f13e572e95a`.
- Existing Kiosk `/kiosk.html` renderer scope only. At 320 px with 150% root text and at 1280 px, a synthetic interrupted paid-break capture used to leave the staff ID and masked PIN on screen without a full-form exit. The generic warning correctly avoided claiming success or failure. Candidate makes **Clear my details** the primary action only after an unconfirmed desktop capture; the existing Confirm action remains outlined and follows the same capture policy/handler. No changes to the Rust bridge, lease/credential rules, records, synchronization, browser-backed attendance, or known rejection paths.
- Keyboard Tab from Confirm then Enter clears the staff ID, PIN, alert and obsolete break selection, focuses Staff email or ID, and leaves Confirm Clock In disabled. The bridge audit remains exactly one prepare and one attempted capture, with no confirmation, retry, sync or deletion. A separate explicitly entered clock-in still shows the local **Waiting to send to ChemistTasker** receipt, not server approval. No browser API or real bridge outside isolated synthetic fixture.
- Production kiosk renderer built in acceptance profile with loopback endpoint. Kiosk TypeScript exit 0. Baseline 2/2 characterization verified absence of any full-form exit; final 10/10 Chromium on the exact build (2 new, 8 adjacent queued/recovered, privacy, unknown and browser-backed status cases). Two new scoped WCAG A/AA Axe checks passed and the four adjacent Axe scans remained green. At both widths the new button fully fits and is at least 44px. Actual paired healthy baseline and final normal counter screenshots are byte-identical; see SHA256SUMS. Exact changed-state frames are `final/**/counter-unconfirmed-action-*.png`.
- Local browser renderer, synthetic bridge and data only. No Windows installation, actual PIN, live attendance, changes to offline authority, deployed build, or new route count.

Integrated source and fixture match the isolated exact commit. An existing renderer scope only. No native code, lease, attendance permission, offline record or installed evidence.
