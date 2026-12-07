# Separate landing content from the dark navy footer

Previous exact product source recorded in backup: `7726afca144677e1a5c1c5eaf852557bbbdaa2de` (tree `155a457956f97829f8ad74a448aa5ea8edd7b3bb`).

New exact product source: `d7a35115c338e620e6704fbb46bf1ad150767023`.

Expected tree: `054f1e3cc7cefab527eff90e734b44b434fd1421`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Wave 104: teal escalation, lavender app panel, navy footer

Source d7a35115c338e620e6704fbb46bf1ad150767023 on exact Wave 103 parent 7726afca. The user chose teal for escalation and asked that content bands not look like the end of the page. Sea-glass section with a rich teal stage and light controls, not another full-width dark band. The app-download card has a light lavender gradient; the existing workspace illustration inset uses the branded violet instead of navy. The navy footer, hero imagery, underlying typography and responsive positioning, destinations, original animation timing and tier logic are unchanged.

Production Next standalone build including TypeScript and six Chromium profiles (320–1440px, including 320 at 200% root text) passed. Three permanent focused Playwright tests passed. At each audit size: no page overflow, reduced motion starts paused, keyboard tier selection works, original store badge URLs retained, landing and pricing navy footers match. Matched 390px and 1440px hero snapshots are pixel-identical, as is the desktop footer; mobile footer styling is unchanged. Visually inspected the actual 390px teal demo and lavender app card. Calculated contrast of ordinary visible text against primary section/caption/control/app surfaces is at least 4.82:1; this is not a claim of full SVG/all-state or device accessibility acceptance. No main merge, deployment, or additional route count.

Scoped public appearance and usability evidence, not a full installed or staging gate.
