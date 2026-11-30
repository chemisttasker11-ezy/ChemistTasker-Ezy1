# Native, recovery and security receipt — f3496d2f

**All gates covered by this receipt passed on the exact source below.** Both native archives and their decisive business evidence received independent review. This receipt does not replace the separately tracked overall project/release gates or approve a production deployment.

## Immutable source

- Candidate: [f3496d2f0acd4ef89edf6661ce0cbeff53a5a982](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/commit/f3496d2f0acd4ef89edf6661ce0cbeff53a5a982).
- Tree: `c2a8d494572cec1807bec6f3641fed7f70ef42e2`.
- Workflow event merge: `080ba92afa8c5da86449c3b1f421cccdbd5fe6a6`; its tree is identical to the candidate tree.
- [Native workflow at this commit](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/blob/f3496d2f0acd4ef89edf6661ce0cbeff53a5a982/.github/workflows/native_mobile_acceptance.yml); SHA256 `f0413f353ce0224131417061bd2edcceca546fa44be662274fd78cba10f8222c`.
- Frozen: 2026-11-30T16:56:27Z.

## Hosted outcomes

| Gate | Immutable job | Actual result |
|---|---|---|
| Android native acceptance | [141977443954](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455554103/job/141977443954) | Passed at 16:32:20 UTC; complete installed journey, actual chooser and effective compiled flag |
| iOS native acceptance | [141977444422](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455554103/job/141977444422) | Passed at 16:43:10 UTC; complete installed journey and native revision-2 PDF share XCTest |
| Candidate recovery | [141977444873](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553575/job/141977444873) | Passed; 12 comparator controls, 94 historical contracts and original upgrade/restore/rollback assertions |
| Production configuration/security contracts | [141977444221](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455553575/job/141977444221) | Passed; 7 contracts and actual `PRODUCTION_SECURITY=PASS` |

### Android

The retained terminal log binds checkout to `f3496d2f0acd4ef89edf6661ce0cbeff53a5a982`, confirms the React Native 0.88.1 patch, 21 configuration contracts, and `BUILD SUCCESSFUL in 27m 54s`. The emulator was `emulator-5554`, model `sdk_gphone64_x86_64` / device `emu64xa`. Maestro 2.11.0 recorded **87 completed commands, one optional Not now warning, three conditional branches and no failed commands**. The conditional branches were an absent Open-in-app prompt and two iOS-only branches.

The actual journey exercised persona/pharmacy selection, persistence across restarts, deep links, the camera screen, invoice revision 2, `Sent`, `616.00`, captured test PDF delivery and `Share PDF`. Required chooser assertion 90 completed, and Android logcat records the real `ChooserActivity`. The native `disableViewPreallocationAndroid` flag was **true across process IDs 3661, 4806 and 5166**, with the actual `ANDROID_PREALLOCATION_MITIGATION=PASS` marker.

The command record is `home/runner/.maestro/tests/2026-11-30_162802/native-acceptance/commands.json` inside the Android archive. Flag evidence is `tmp/android-native-flags.txt` and `tmp/android-logcat.txt`. **No screenshot of the successful Android share screen is claimed:** the archive contains only the unrelated optional-prompt warning PNG.

### iOS

The selected device was **iPhone 17 Pro, iOS 26.4.1, arm64**, UUID `6F076DFB-80FD-49B9-9B76-5B3E028B2E1E`. Simulator boot ran from 15:59:33 to 16:02:40 UTC. The exact guest preference write/read and `0` assertion passed from 16:02:41 to 16:03:28 under the reviewed two-minute setup limit. The retained file confirms `com.apple.WebUI.AutoFillPasswords=0`; production app autofill is unchanged.

The Release app build with embedded JavaScript passed. The build phase ran from 16:04:45 to 16:29:04 UTC. Actual compiler-cache evidence shows **2,333 cacheable calls, 2,214 direct hits (94.90%), 119 misses and one uncacheable call**. The job restored **215,532,777 bytes** from the key ending `c83424ddcb709c688fad93455b61c1aa97169e78`, then saved **219,058,100 bytes** under the key ending `080ba92afa8c5da86449c3b1f421cccdbd5fe6a6`. These are current-job measurements, not a future-build or speed guarantee.

The main Maestro journey recorded **89 completed commands, six conditional branches, no warnings and no failures**. The six branches were three absent Open-in-app prompts, two Android-only keyboard branches and the Android-only chooser assertion. Mandatory biometric title wait, explicit Not now dismissal and title-absence commands **13–15 completed**, followed by Admin selection **18**. Bootstrap separately completed seven commands; consent finish completed three with one optional Open warning.

Invoice revision 2, `Sent`, `616.00` and `Share PDF` completed. The actual native XCTest **`testRevisionTwoPDFIsPresentedInSystemShareSheet` passed: one test, zero failures, 4.703 seconds**. The retained screenshot was visually reviewed and shows the native share sheet presenting **`invoice-1-INV-000001-revision-2`, PDF Document · 13 KB**, with the app’s `Sent`, `Revision 2` and `$616.00` visible behind it. The captured test-delivery marker also passed.

Decisive iOS archive entries:

- `Users/runner/.maestro/tests/2026-11-30_163251/native-acceptance/commands.json` — main journey and biometric/selection records.
- `tmp/native-share-test.log` — actual native XCTest result; result bundle at `tmp/native-share-acceptance.xcresult/`.
- `tmp/ios-simulator.png` — actual invoice/share screenshot, **700,191 bytes**, SHA256 `d7dfea8b69d49abf802f8b1347d38c20f8422af4ebd8f5345a83d35a8f482b38`.
- `tmp/ios-simulator-preferences.txt`, `tmp/ios-ccache-restore.txt`, `tmp/ios-ccache-environment.txt`, `tmp/ios-ccache-stats.txt` — actual setup/cache receipts.

## Recovery

The hosted rehearsal used PostgreSQL 16.16 and baseline `1f00f6b4c8e9f9d85f94110741211998b38c7465`. Baseline and restored-baseline inventories contain **199 tables**; candidate and restored-candidate inventories contain **238 tables**. The upgrade inventory retains **199 original-table projections**. Original candidate restore, baseline restore and pre-existing-cell preservation assertions completed before `CANDIDATE_RESTORE_AND_BASELINE_ROLLBACK=PASS`.

The downloaded archive’s bytes, hash, source identity, result and inventory counts were read locally. Independent review also verified its CRC/source/result. **No local database replay or production restore is claimed.**

## Immutable artifacts

| Evidence | Artifact metadata | Bytes | SHA256 |
|---|---|---:|---|
| Android | [15399536922](https://api.github.com/repos/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/artifacts/15399536922) | 2,149,441 | `20b4cbd0927e6e0a84b75719a7b5d68db9b95840f141111787453f3d5b4de3e0` |
| iOS | [15399598362](https://api.github.com/repos/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/artifacts/15399598362) | 38,407,548 | `5ecfe4c6b1fb52148ec2776647f65948edac8f3722f32d783ab3059f43987af5` |
| Recovery | [15397461417](https://api.github.com/repos/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/artifacts/15397461417) | 481,662 | `e9de68df1fc144755a821db53965fbeaf899587361cb087d2b0c9ad8e347cdd9` |

Each adjacent JSON artifact record also includes its immutable archive endpoint and hosted expiry, **2027-02-28T15:53:45Z**. Raw decoded logs and large archives remain outside these publication files; their hashes and decisive archive paths are retained.

## Independent receipts

The following independently prepared receipts are identified by exact file hash for inclusion alongside the publication bundle:

| Scope | Receipt | SHA256 |
|---|---|---|
| Android | `f3496d2f-android-independent-receipt.json` | `4500c3e0b58a6f207b27be3975ffa713ad857f6aae43b6d16d99ba42cc4d32d8` |
| iOS | `f3496d2f-ios-independent-receipt.json` | `c72f5bf2a42bffb5a5ae93378b81c2502e168639024655cb6f528dcd05f3b9ed` |
| Recovery | `f3496d2f-recovery-independent-receipt.json` | `07bdb69e36e80d1cc75a1ebc9b05e69a9ac8b22c989d073a658e4423f2bacf72` |

## Scope

These are finite emulator/simulator journeys and synthetic recovery/security checks. They do not establish physical-device, App Store distribution, comprehensive visual/product, live-provider or production restore acceptance. Earlier-source and isolated-probe results are not substituted for this candidate. Other owner decisions and release requirements are tracked separately.
