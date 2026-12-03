# Phase 4 Wave 12: internal Worker Home headings at enlarged text

| Item | Exact source |
|---|---|
| Matched before | 9f6111892e8a8ac7495db1111d6619a92eeaad15 |
| Product change | e33422ea1e954d24f858cd4bc827f6e234f257f1 |
| Same product code plus mounted checks | 22eed5b95c775883eae43804959115e479b2307b (tree b22d413fe470c7133d477855eb8fa970bada0a4a) |

The actual staff Home renderer split **Requests** into “Reques” / “ts” at 320px with browser zoom set to 130%. At the same state **This week** took two lines and **Hours this period** took three. After the change each heading fits on one line in that viewport. The title reserve for Requests is 188 screenshot-coordinate pixels versus 72 before. The unchanged **My leave** action moves below the title only when both do not fit side by side. Its touch area, label, icon, focus order and destination are unchanged. No forced horizontal scrolling or capped text to manufacture fit.

The canonical SectionCard uses opt-in intrinsic flex wrapping against the actual card width; the title reserve scales with native fontScale and the icon space stays fixed. Only This week, Requests, and Hours on internal Worker Home opt in. Normal and wider controls stay inline. Native minimum touch token remains 44pt iOS / 48dp Android in mounted prop checks. No API, pharmacy/role, data, copy, attendance, finance, authentication, navigation, style token or runtime dependency changes.

Actual image pairs are in the before/after evidence directories: staff-populated-320-zoom1.3-{before,after}-Requests.png, staff-internal-320-zoom1.3-{before,after}-{This-week,Requests,Hours-this-period}.png, plus normal and expanded controls. Use card images for exact visual geometry; viewport captures follow matching keyboard interactions and are not first-fold screenshots. 390px normal Requests and default shared SectionCard 320px/130% controls were byte-identical before and after.

## Checks

- Actual matched loopback RNW browser runs: eight at each source. Route entry modules loaded real Worker Home and canonical card, with locked fonts, shell/RNW compatibility shims, synthetic reads/navigation and blocked external traffic. Covered 320, 360, 390 widths and browser zoom 1x/1.3x; empty and populated staff; pharmacist; default canonical control. Keyboard route intents remain /otherstaff/roster, /pharmacist/roster, /my-leave, /my-hours. No claim that separate destination routes ran. Fixture includes an unrelated user whose private rows remain absent; the current worker's fixture rows show Waiting and Approved. Touch boxes are 44px normal and 57px at 130% browser zoom. Scoped axe on final populated Requests at 320px/130% returned zero violations under selected WCAG 2 A/AA and 2.1 AA tags; not certification.
- 19 Node checks: three new mounted card style/target/scaling checks and 16 prior Worker Home logic/fallback checks. Full source-mapped Expo TypeScript passed at runtime source e33422ea, with no application source change in the tests-only commit.
- Impeccable Operate, adapt native and craft floor applied to the bounded refinement (launcher cache unavailable). Design System and token rules preserve canonical typography and controls; React Native guidance is applied to touch-first target size, layout and text scaling; original Phase 4 NA01 and premium brief inform preserving reachable actions and truthful scope.

This is not installed Android/iOS or OS Dynamic Type evidence. Browser CSS zoom is a text/room stress case but not a native OS text-scale simulation. Installed layouts, VoiceOver/TalkBack, platform font settings, gestures, complete native routing and production data remain unverified.

## Portable runner

Extract wave12-worker-home-density-rnw-fixture.tgz into separate scratch directories. Set CT_SOURCE_ROOT to the exact restored checkout with installed lockfile dependencies. Set CT_FIXTURE_FONTS to a directory containing Inter_400Regular.ttf, Inter_500Medium.ttf, Inter_600SemiBold.ttf, Outfit_500Medium.ttf, and Outfit_600SemiBold.ttf copied unmodified from installed mobile packages. Set CT_VITE_JS, CT_PLAYWRIGHT, CT_AXE_JS, CT_LUCIDE_WEB and CT_CHROMIUM to installed Vite, Playwright, axe, Lucide web CommonJS entry and Chromium paths. Set CT_EVIDENCE_OUT and distinct CT_PROBE_PORT values for each run.

~~~sh
bash run.sh before internal:320:1.3 populated:320:1.3 internal:320:1 internal:360:1.3 internal:390:1.3 internal:390:1 populated:360:1:pharmacist control:320:1.3
bash run.sh after internal:320:1.3 populated:320:1.3 internal:320:1 internal:360:1.3 internal:390:1.3 internal:390:1 populated:360:1:pharmacist control:320:1.3
~~~

The final paired command exited 0 at exact baseline 9f611189 and after 22eed5b9. A fresh extraction of the portable tarball repeated both 320px/130% cases and produced byte-identical PNGs for populated and empty Requests.
