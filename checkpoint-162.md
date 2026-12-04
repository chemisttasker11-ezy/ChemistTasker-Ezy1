# Phase 4 checkpoint 162 (same-scope Coverage regression)

Prior checkpoint 161 source f37e46be24ff6ef2036e4726ac47fe672b32ae01 / tree 9cead5a299ad07aa42f09eda77c9d082fe725db7. Apply checkpoint-162.patch (SHA-256 16d675537d981c1bc7727592f602bee64d1382a7946b862979b0982788544a56) to restore a1f4b81824cc76b576bb867e092814135ec34b7d / tree be3e2b4d07bd205aaf70f7b48076a04b969e37fe.

Synthetic read-only test fixture only; Coverage runtime unchanged from 161. Exact local 13 candidate Chromium cases (12 same-site/week valid scoped status+flag states plus one read failure with no misleading badge and unchanged disabled checks), four adjacent Staff/Day cases, Vite build and TypeScript pass. Actual 390/1440 captures reviewed by implementer; independent visual review and complete proof archive pending. No live user/data, auth rules, publishing, archiving, real write, remote gate or deployment. Earlier Wave32 proof is pinned to its exact separate source in checkpoint 160.
