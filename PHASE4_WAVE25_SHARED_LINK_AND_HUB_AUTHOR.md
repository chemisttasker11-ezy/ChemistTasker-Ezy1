# Phase 4 Wave 25: clearer shared links and readable Expo Hub authors

Integrated product source be45bac5d558a6ae3c8b79af195a611c5cd65176; exact tree 8901052cc81b11a118ed7e8b9ce66ddbbc14f35e. Baseline c4f72c167e85aeb4e31900974278cc0cd67a8073. These are two small parts of the Phase 4 programme, not final acceptance. The original package and premium design direction both apply.

| Actual rendered area | User-visible result | Focused proof |
| --- | --- | --- |
| Expo community Hub feeds, 320 CSS px at simulated 130%, ordinary 390 CSS px control | Author names, roles and timestamps no longer clip. The photographic cover/avatar and violet fallback artwork remain. The existing author options icon has an accessible name; its permissions are unchanged. | [Matched RNW examples](visual/wave-25/expo-hub/EXPO_HUB_POST_AUTHOR.md), including [photographic before and after](visual/wave-25/expo-hub/visual/long-320x130-pair.png); four matched journeys, three scoped axe scans (zero), 50 adjacent mounted checks and TypeScript. Ordinary 390 screenshot byte-identical. |
| Next public individual shared-shift link | Sign-in only when the server explicitly requires it, with exact return path and no access promise. An unavailable link leads to other shifts. A temporary failure retries that same read, without replaying any write. | [Matched standalone captures and checks](visual/wave-25/public-share/PHASE4_WAVE25_NEXT_SHARED_SHIFT_RECOVERY.md); 11 Chromium journeys, nine scoped axe/geometry checks, production build and 14 adjacent public route contracts. Healthy 390/1440 screenshots byte-identical. |
| Combined candidate | Three changed paths (one scoped Expo card, one Next detail and its browser spec); no styles, copies, or layouts on the protected boards. | [Exact source](visual/wave-25/integrated-source.txt) and [combined verification](visual/wave-25/combined-verification.txt): Expo TypeScript and 41 Next public contracts passed. Source recovery starts at the preceding tree and uses checkpoints 135–137. |

## Independent visual criticism, not a score

**Expo Hub.** Usability improved: no hidden author facts at large text; existing menu is still individually reachable by keyboard. Composition remains legible as the longest header gains two lines. The unchanged cover, violet detail, and photo keep the brand and human context. A literal separator can fall at the end of a line, a minor trade-off, not a clipping regression. Reviewed final lane source 73fd8a554e0c202a8ea8a41fa39f4ff3b571926a. RNW does not prove installed VoiceOver, TalkBack or system text layout.

**Next shared detail.** Removing competing filled buttons restores an obvious next step on mobile. Navy footer, logo, and violet CTA keep their authored expression; the success layout does not change. Temporary failure reads as recoverable, and sign-in does not imply access. The independent reviewer challenged technical token wording and the CTA promise; both were corrected and independently re-rendered. Reviewed final lane source 28842008831625826545b39de9fb35024bb123c5. An inherited pink alert was not redesigned. Board visuals remain frozen.

## Boundaries and next work

The Hub confirms the original appearance floor while improving the interaction detail. The Next change is scoped to an individual exceptional recovery panel. It does not verify Vite or Expo's corresponding share-link routes, which still warrant matched role and permission review. Do not infer deployed or provider-backed authentication, installed Android/iOS, signed Windows acceptance, or full release readiness. Phase 3 draft #287 is independent, read-only and unreconciled in this checkpoint. No hosted acceptance or production work was started.

