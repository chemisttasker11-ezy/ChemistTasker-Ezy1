"""Observe the compiled Android renderer flag in the native acceptance build.

The RN 0.88.1 mitigation belongs to the normal stable feature-flag provider.
This observer runs after standard startup; it never overrides feature flags.
"""

import argparse
import json
from pathlib import Path
import re

TAG = "ChemistTaskerNativeFlags"
FLAG = "disableViewPreallocationAndroid"
EXPECTED_REACT_NATIVE_VERSION = "0.88.1"
INITIALIZATION = re.compile(r"(?m)^([ \t]*)loadReactNative\(this\)[ \t]*$")


def verify_installed_version(package: dict) -> None:
    """Bind the mitigation proof to the actual resolved React Native package."""
    if package.get("version") != EXPECTED_REACT_NATIVE_VERSION:
        raise ValueError("Review the preallocation mitigation for this React Native version")


def observe_application(source: str) -> str:
    """Add one read-only log after the generated application's normal startup."""
    matches = list(INITIALIZATION.finditer(source))
    if len(matches) != 1:
        raise ValueError("Expected exactly one standalone loadReactNative(this) call")
    if TAG in source:
        raise ValueError("The generated application already contains the flag observer")
    match = matches[0]
    observer = (
        f'{match.group(1)}android.util.Log.i("{TAG}", '
        f'"{FLAG}=" + '
        f'com.facebook.react.internal.featureflags.ReactNativeFeatureFlags.{FLAG}())'
    )
    return source[:match.end()] + "\n" + observer + source[match.end():]


def verify_log(log: str) -> None:
    """Require the active JNI-backed flag to be true in every observed process."""
    values = re.findall(rf"(?m)^{FLAG}=(true|false)\s*$", log)
    if not values:
        raise ValueError("No compiled renderer flag was observed in emulator logcat")
    if any(value != "true" for value in values):
        raise ValueError("The installed app did not enable the preallocation mitigation")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("prepare", "verify"))
    parser.add_argument("path", type=Path)
    args = parser.parse_args()
    if args.action == "prepare":
        mobile = Path(__file__).resolve().parents[1]
        installed = mobile / "node_modules" / "react-native" / "package.json"
        verify_installed_version(json.loads(installed.read_text(encoding="utf-8")))
        applications = list(args.path.rglob("MainApplication.kt"))
        if len(applications) != 1:
            raise ValueError("Expected exactly one generated Kotlin MainApplication")
        application = applications[0]
        application.write_text(
            observe_application(application.read_text(encoding="utf-8")),
            encoding="utf-8",
        )
        print("Added a read-only renderer flag observer after standard Android startup.")
    else:
        verify_log(args.path.read_text(encoding="utf-8"))
        print("ANDROID_PREALLOCATION_MITIGATION=PASS")


if __name__ == "__main__":
    main()
