# Scoped performance: owner overview first usable view

Before: f77d2afd4ea6e1eda284fe7ac0e46e81131b2c53. After: build 3b758c44d2ff7dd896600d9d7760c95886e06f11. No subsequent Vite source or dependency changes in Wave 11; later code touched Next and its browser test only. The root ran two production Vite previews on loopback against the same synthetic owner, internal pharmacy, and invoice fixture. Five cold 390×960 Chromium runs each, alternating order, CDP CPU 4× throttling; external networking blocked. The timed milestone was when the upcoming-shifts heading and exact invoice amount had rendered, not LCP, INP or live network speed.

| Measure | Before | After |
| --- | ---: | ---: |
| Upcoming-shifts heading y, median (all runs same) | 945px | 457px |
| Content-ready median | 3,993 ms | 3,712 ms |
| Content-ready observed range | 3,545–4,730 ms | 3,402–4,382 ms |
| Vite boot JS/CSS directly linked in HTML, raw | 1,257,398 bytes | 1,257,318 bytes |
| Same, gzip level 9 estimate per asset | 385,568 bytes | 385,558 bytes |
| Owner dashboard GET sequence, every run | platform then internal/101 | platform then internal/101 |

The viewport gain is consistent. The timing ranges overlap on this synthetic shared runner: no production speed or accessibility improvement is inferred from timing alone. No startup payload growth beyond noise. HTTP caching, route-transition data fetch volume beyond this route, long-list scrolling, real network measurements, CLS, INP, and physical device performance remain to be profiled. The same initial platform and then selected-internal GETs precede the page in both versions; eliminating redundant work responsibly is a separate scoped follow-up, not an authority change in this wave. A Vite >500 kB minified warning remains.

Data: paired JSON and baseline/final size inventories alongside this note. To replay, install locked dependencies and build the exact versions with VITE_API_URL and VITE_API_BASE_URL set to http://127.0.0.1:8000. Serve each build in Vite preview on different loopback ports; export CT_SOURCE_ROOT for its fixture helper and CT_CHROMIUM pointing at the local Chromium executable. Run node owner-first-view.mjs http://127.0.0.1:45219 http://127.0.0.1:45220. Run python bundle-weights.py with each build directory. The packaged runner changes only how the dependencies/browser are located.
