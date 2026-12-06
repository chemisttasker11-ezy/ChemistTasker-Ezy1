# Public verification preserves the route when confirmation is uncertain

Previous exact product source recorded in backup: `cf1988a132d466bbb9079ed9ccd4f83a4da2e5b7` (tree `f32bab46688e594ffe67a9582270f5af2d8cc64a`).

New exact product source: `7dad882671008f1b0fec28cd90f2ccc23d9f3309`.

Expected tree: `b05d28ac0afbec564c386bcc0c6c1adee364386b`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Connected Public J01: reopen email verification and retain the public return

- Verified baseline source: 3b26e51cac964228c4264e451ee42720dda6260e. Exact isolated source: 9aea63df8b0ac3f89c6a09a620099e33bf88729e, product tree ae8da66d75ab446947e41013047032f590317038. One migrated Next UI file and its durable fixture/instructions. No push.
- Real built Next routes and actual Next BFF proxy, synthetic loopback API only. The fixture holds requests and validates the forwarded origin and CSRF for checked verification/login POSTs. It accepts only its local generated HttpOnly cookie, rejects unrelated writes, and blocks all remote browser destinations. Synthetic addresses use the reserved invalid domain. No real account, database, email, credential, production or staging site, application, posting or payment was used.
- Candidate production build including TypeScript passed. Exact Chromium 3/3: 320 px at 140% text, 1440 px and a separate accepted-but-unconfirmed sign-in path. Original build 2/2 characterization of the same compact and desktop routes. Scoped Axe WCAG A/AA check passed at 320; the inline sign-in action remains inside viewport and retry target is at least 44 CSS px. Both matched idle screenshots byte-identical (existing logo, card, forms and CTA). Visible compact outage explains uncertainty and includes an actual inline sign-in link; retry can use the existing Verify button.
- /otp-verify: cold link has no email in URL and has a safe explicit return destination. Invalid code is distinct from a held 503; original fields are retained, duplicate keyboard submit does not add another verification while pending or after confirmation. If a successful verification may have lost its reply, the alternate action can sign in without requesting or sending another code.
- /login: verified flow enters the exact canonical Next sign-in, carries only the scoped return in the URL, and produces synthetic cookie-authenticated identity through the real BFF. Alternate sign-in from the uncertain verification also retains that return. Existing recovery and privacy rules remain unchanged.
- /shifts/public-board: actual mounted scoped board returns to the original organization query and hash after login, with observed reads restricted to the same synthetic organization. No board mutations. Supplemental existing route scope only; zero new route keys and no entire J01/J04, live provider delivery, installed-device, or launch sign-off.
- Seven adjacent existing Chromium checks passed on the same production candidate: both reopened resend checks, both existing OTP-to-board continuations, both register/reset navigation controls, and the unsupported-return control. That adjacent group replaces browser API responses as before; it is not additional BFF or provider proof.

Integrated exact product and test files match the isolated verified source. Existing confirmed route keys only, no added route count, zero live sign-in/provider actions and no full J01 or device claim.
