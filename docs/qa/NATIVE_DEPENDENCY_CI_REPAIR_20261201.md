# Native dependency CI repair — 1 December 2026

## Source and observed failure

This bounded repair starts from published commit `637a4c6ceaafce84d9c85e3313571ea998b0059c`.
Shared Core CI run `46577949118`, mobile job `142406218957`, completed its functional steps but failed the unchanged `security:dependencies` gate on `GHSA-qxr8-q827-836c` in `glob`.
Its PR merge checkout was `a85d43bfd9e59e2868ce919a32099ff3e66ef2be`.
The actual failed log is retained as `security-637a-job142406218957.log` in the session evidence directory.

A fresh audit during this repair also reported `GHSA-ghv9-86vm-4v8m` in the already locked `cross-spawn@7.0.6`.
Both advisories were confirmed against their upstream GitHub advisories and release notes.

## Changes and scope

| Dependency | Previous | Updated | Reason |
| --- | --- | --- | --- |
| Expo-scoped `glob` | 14.0.2 | 14.0.6 | Bound pattern and ignore expansion; preserve literal braces in absolute ignore roots. |
| Expo-scoped `minimatch` | 11.0.1 | 11.0.5 | Required by patched glob; the previous inherited override would force an incompatible older helper. |
| `@isaacs/nonrecursive-glob-match` | 1.0.1 | 1.1.0 | Required by minimatch 11.0.5. |
| `cross-spawn` | 7.0.6 | 7.1.2 | Patch Windows batch argument injection and preserve resolved Gradle batch paths. |

All six existing Expo glob overrides remain scoped to those tools. npm places patched glob and minimatch under the actual CLI and fingerprint consumers; the verifier now checks those exact locations and every installed glob copy. The separate `expo-mcp` glob 11.1.0 copy is outside the reported affected range and remains unchanged.

Every cross-spawn consumer already accepts its 7.x range. The exact 7.1.2 override keeps a single copy for Expo, React Native debugger tooling, MCP tooling, ESLint, foreground-child and patch-package. The verifier checks that each real consumer resolves that copy. Version 7.1.2 includes the upstream correction for Windows Gradle batch files introduced after the initial 7.1.0 security release.

The legacy root minimatch 3.1.5, all installed security patch fingerprints, every pre-existing behavioral assertion and the audit exception policy remain intact. The stale nested minimatch guard rejects the old version while permitting exactly the helper required by patched glob. No advisory was added to the accepted exception list.

## Targeted verification

- Clean `npm ci` succeeded, including shared-core preparation, patch-package and the installed dependency fingerprint gate.
- `npm run test:security`: **48 passed, zero failed, zero skipped** in 4.143 seconds.
- `npm run security:dependencies`: **passed**, with its unchanged live `npm audit --omit=dev` reporting **zero dependency entries and zero advisory entries** at verification time.
- The real `expo config --type public --json` command succeeded for ChemistTasker SDK 58 and its 18 configured plugins.
- The real Android production bundle export succeeded: **5,775 modules**, 113.388 seconds, one 14 MB Hermes bytecode bundle. SHA-256: `9af2e08f12c096c403514bae129d7aeaeb7eb1dd5136df7f10b33b783d58b4f8`.
- `git diff --check` passed.

Before the fix, the installed glob 14.0.2 accepted the amplified pattern and ignore probes, taking roughly 8–9 seconds each, and returned the file that the literal-brace absolute ignore should exclude. The new controls exercise both actual Expo consumers, reject the amplified pattern plus string/array ignore variants inside a three-second isolated process, and preserve ordinary matching and exclusion.

The shipped cross-spawn 7.0.6 Windows parser accepted CR and LF argument separators. The updated controls execute the shipped parser and escape modules with an explicit Windows path-resolver fixture; they verify rejection of CR, LF and CRLF, batch-name variants, quote and environment-variable handling, disabled delayed expansion, resolved Gradle paths, and ordinary executable arguments. Separate real Node subprocess and Expo spawn-async calls verify argument round trips, output and nonzero exit status.

Those parser controls run on Linux. They are **not** a Windows operating-system execution claim. Native installed Android/iOS acceptance remains a separate CI gate; the successful bundle export does not substitute for it.

Independent review of source commit `de972fea59ff0669dea04aa07f7d8b235a6b1415` found no blocking issue in the five-file scope, dependency coverage, preserved audit policy or behavioral controls. The reviewer independently reran the same security script: **48 passed, zero skipped**, 2.437 seconds (`native-dependency-independent-review.log`).

## Evidence and upstream references

Session evidence files: `native-dependency-final-ci.log`, `native-dependency-security-tests-final.log`, `native-dependency-security-audit-final.log`, `native-glob-expo-config.json` and `native-dependency-android-export.log`.

- [Glob advisory](https://github.com/advisories/GHSA-qxr8-q827-836c)
- [Glob 14.0.6 release](https://github.com/isaacs/node-glob/releases/tag/v14.0.6)
- [Cross-spawn advisory](https://github.com/moxystudio/node-cross-spawn/security/advisories/GHSA-ghv9-86vm-4v8m)
- [Cross-spawn 7.1.0 security release](https://github.com/moxystudio/node-cross-spawn/releases/tag/v7.1.0)
- [Cross-spawn 7.1.2 Gradle compatibility correction](https://github.com/moxystudio/node-cross-spawn/releases/tag/v7.1.2)
