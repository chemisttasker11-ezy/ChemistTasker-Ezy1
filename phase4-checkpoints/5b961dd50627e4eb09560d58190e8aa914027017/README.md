# Serve the approved original mark as the small, versioned site icon

Previous exact product source recorded in backup: `1c66bb2b29cc03a8cd0b88d6f08470f54583db31` (tree `ad3dbd90d8eddd3a3316ac9f080429f9aeb4a582`).

New exact product source: `5b961dd50627e4eb09560d58190e8aa914027017`.

Expected tree: `101966fd54077fd4acd4913b36233fd3fd0e3f52`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Exact ChemistTasker mark, served as a compact tab icon

Base `c7f658767993503128994857938171e98c3564b3`; isolated source `90943411bc5cce21548b1150718a03f91a313da4`, tree `dd3a0d76d8bd814afb6f6c83bab1aa4334433e0e`.

- Exact original-art provenance: owner repository trace correction `43442cc` records that this is the original `official-logo.png` derivative from the brand branch, not the discarded wordmark redraw. The source SVG is byte-identical between the two applications in `a10b580`: SHA256 `06a16252d195a2bbb588ecb81b4bc04727b7ebabddcc9443e71ebea4c2fb0c07`. The canonical original raster bytes also match both apps. The candidate SVG is exactly those 1,127 bytes. The fallback ICO contains native 16×16 and 32×32 transparent frames (2,211 bytes) proportionally rasterized with existing Sharp then packaged with Pillow. No new artwork, measurements, palette or app dependency. The attached magnified 16px raster illustrates readability on a light and dark field, not real browser chrome or native device proof.
- Exact baseline production Next/Vite build and browser fixture: 4/4 applicable old-state checks and one candidate-asset check intentionally inapplicable. Next public documents shipped no icon link and the conventional URL returned 404. The actual Vite dashboard document (both direct and through the real standalone Next rewrite) linked a 1,390,595-byte PNG. No old art file was removed because it can be used elsewhere.
- On exact candidate, production Vite build plus Next build/typecheck and 5/5 local Chromium checks passed. Real built Next Home, Pricing and Login HTML advertise both compact icons. Vite dashboard HTML is likewise hooked, both direct and behind the production Next rewrite. The candidate returns HTTP 200 for conventional `/favicon.ico`; both server roots return correct image media types, exact SHA256 bytes, and valid framed ICO. The vector path and linked ICO query carry content versions. Existing broader Nginx/cache policy is untouched.
- Healthy public Home and Pricing comparator views waited for actual pharmacist portraits and actual settled pricing content at 390 and 1440. Three matches are pixel-exact. Home desktop only differs in 10 of 1,382,400 pixels at the existing secondary photograph’s composite edges, maximum 7/255 channel delta. Both real portraits, text, dimensions and layouts are intact. No public/worker boards, route behaviors, navigation, page artwork or visual tokens changed.
- Loopback production-mode build evidence only; not a staging or production rollout, native icon review, deployed gateway-header assertion, or an additional route key.

Independent visual GO for original 16px and 32px fallback, including attribution to the reviewed original-art correction. No new route credit or live staging/production action.
