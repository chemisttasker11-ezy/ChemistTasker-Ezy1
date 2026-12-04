# Phase 4 checkpoint 129 — early Expo roster, proprietor dark editor and board fixture

Exact product parent 03243af5c7e582103cb3831099a859962281e967 / bdbdb48ddeb084698e65a557b8287c193ca72f0e; local d7fd55dbb4845d34d27edfd6de6b56022efdc303 / tree 2803773f8939cecde3cbb66b5d1ab37e9bca8bb4.

- Expo Owner weekly roster rendered at 320px/130% visibly truncated names and shift facts. Owner-only opt-in aa673f897cf0a4690bf45057d3b9d6854608d2e8 reflows existing roster rows without changing actions, photo, authorisation, data, or the common default. A further visual density refinement is underway, not accepted yet.
- Isolated Vite editor 6fc8e393c2dba3ec505ac9e717d4f9594c309749 replaces unreadable dark-on-dark form foregrounds with existing semantic theme colors, makes 320px/130% labels/actions readable; changes only PharmacyPageDialogs. Exact matched tests, quantitative contrast and review underway.
- Existing public shifts VM test failed after assertions because it lacked a mocked ApiError export; add only the test mock. Fourteen newcomer tests passed with no late rejection. Owner-directed Board design hold remains unchanged. Broader static Next contracts showed two pre-existing fixture mismatches on exact unchanged production; investigate separately. Production Board work still in flight.
- Apply authenticated chain through 128 then checkpoint-129.patch (SHA-256 29fdf44d75f756e92daa6c74288cb624253f8f4ad52189dccee5886ef21d581f). Diff check passed. No conflicts, hosted gates, installed claims, deployment or Phase 3 change.
