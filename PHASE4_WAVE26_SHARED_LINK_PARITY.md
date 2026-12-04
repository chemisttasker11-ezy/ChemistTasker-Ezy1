# Phase 4 Wave 26 | The right next step on a shared shift link

Reviewed integrated source: a2cffa4825e593a58ecba34ada8a28a47015fa79 (tree 3e1855a136c3c0c73824a5c39f4e9c65e0eb8119), continued from Wave 25 source be45bac5d558a6ae3c8b79af195a611c5cd65176. This is scoped frontend polish, not release or native installed acceptance.

- A link that needs sign-in now offers that step without promising access. The original return and application or referral context is preserved. A sign-in offer is based only on the existing explicit anonymous server response.
- A link that cannot open offers other shifts. An interrupted or temporary read can be retried once per user action against the same link. There are no automatic resubmissions, new writes, or changed authority. Denial does not expose shift details.
- Vite, Expo and Next share the same interpretation of the server response. Only the Vite recovery buttons changed size (44px minimum). The working appearance, board visuals, palettes and platform-specific routes did not change.

| Client | Actual evidence | Limits |
| --- | --- | --- |
| Vite Web | [Rendered comparisons and tests](visual/wave-26/vite/PHASE4_WAVE26_VITE_SHARED_SHIFT_RECOVERY.md): 15 scoped Chromium cases, production and types, 3 scoped axe and 44px geometry at 320/390/1440. Working 390/1440 captures byte-for-byte unchanged. | Synthetic response and browser keyboard activation, not an external login or full assistive-technology pass. |
| Expo | [Rendered comparisons and tests](visual/wave-26/expo/EXPO_SHARED_SHIFT_RECOVERY.md): 20 Chromium RNW journeys, 6 clean scoped axe, 9 route/handoff checks and typecheck. Healthy 320/390 captures byte-for-byte unchanged. Includes the auth-hydration control. | Actual Expo components through RNW; not an installed Android/iOS or OS deep-link/VoiceOver/TalkBack run. |
| Public Next | [Standalone run](visual/wave-26/next-browser.log) on e04a77ab (subsequent changes Vite only): production and types, 11 Chromium and 41 public checks. Five key healthy and recovery images [exactly matched Wave 25](visual/wave-26/next-visual-parity.txt). | Local synthetic response; no provider operation, no production deployment. |
| Cross-client contract | [46 Shared Core tests](visual/wave-26/shared-contracts.log) and [25 exact integrated audience checks](visual/wave-26/integrated-verification.txt) plus Expo typecheck. | These verify what the frontends do with the server response, not a rewritten permission rule. |

Independent rendered review found the primary next step clear while Web’s gradient, typography and purple controls and Expo’s branded alert/card were retained. Failed/denied actions do not mislead, improving confidence without stripping the visual character. Web’s exceptional-state mobile buttons were made a 44px minimum after inspection and rechecked. Actual screen-reader behavior and where focus lands after a Retry refresh remain follow-up evidence, not implicitly passed.

Nothing was deployed or merged. Separate Phase 3 PR #287 was not changed. See the [closure matrix](PHASE4_CLOSURE_MATRIX.md) for remaining journey and installed-device obligations.


Independent 320px Vite pairs: [Sign in before](visual/wave-26/review-320/before/sign-in-needed-320.png) / [after](visual/wave-26/review-320/after/sign-in-needed-320.png), [expired before](visual/wave-26/review-320/before/missing-or-expired-320.png) / [after](visual/wave-26/review-320/after/missing-or-expired-320.png), [temporary failure before](visual/wave-26/review-320/before/temporary-503-320.png) / [after](visual/wave-26/review-320/after/temporary-503-320.png). Final reviewed Vite lane 32c772ed; three independent narrow candidate journeys passed. Longer secondary wording wraps cleanly with the original card and gradient intact.
