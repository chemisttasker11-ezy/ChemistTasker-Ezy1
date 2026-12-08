# Phase 4 W213: restore owner and organisation referral regression checks

Source `9d1ef1a2f4ed37b5f09fd9366842165cd7a8f308`, tree `b8e145d73ea4b5a221cb14b5f7aac989481d3b7e`; parent `06f1e16d2efd1684cc925c4d4dd5e0d273412031`, tree `91931aa633914fd3dea4fd86f07282c0bfba22dc`. The recovery patch replayed to the exact candidate tree.

The two existing referral sharing failures were stale fixtures. The owner case now mounts the real profile read boundary with a valid synthetic account and profile; both exercise subscription cleanup, actual in-flight referral requests and the same stale-share exclusion. No product code changed. The 208 notification, ratings, invoice and finance cases all passed without skips.

The broader local sweep of all Expo script tests ran 1,676 cases: 1,625 passed and 51 failed. Examples include missing UI and dimension mocks in the QR and workforce harnesses, dependency tests and older route assertions. These failures block claiming a clean full sweep; they should be triaged, not classified wholesale as product defects or dismissed wholesale as stale. No installed/native provider, merge, deployment or increased route coverage.
