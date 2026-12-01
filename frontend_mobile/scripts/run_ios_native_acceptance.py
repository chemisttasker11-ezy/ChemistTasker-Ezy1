"""Run the unchanged common + C journey around checked iOS calendar changes.

Maestro 2.11's iOS calendar setter uses AppleSimulatorUtils 0.9.10's direct
TCC database writes. Use Apple's simctl privacy command at the existing two
boundaries. Every other command, including all UI permission observations,
keeps its original order and values. No app or Maestro binary is modified.
"""

import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

import yaml


APP_ID = "com.chemisttasker.app"
DENY = {"setPermissions": {"permissions": {"calendar": "deny"}}}
ALLOW = {"setPermissions": {"permissions": {"calendar": "allow"}}}
PERSONA_SETTLE = {"waitForAnimationToEnd": {"timeout": 5000}}
CAMERA_SCROLL = {"scrollUntilVisible": {
    "element": {"text": "^Centre the kiosk QR inside the frame$"},
    "direction": "DOWN", "timeout": 30000, "centerElement": True}}
OPEN_CAMERA_SCROLL = {"scrollUntilVisible": {
    "element": {"text": "^Open camera$"},
    "direction": "DOWN", "timeout": 30000, "centerElement": True}}
PHASE_NAMES = ("common-c-dispute", "calendar-denied", "calendar-regranted-c-restored")
FORBIDDEN = {"clearState", "clearKeychain", "evalScript", "runScript"}
# New command containers require review rather than hiding mutations inside an
# unexamined repeat/retry block. The current flows only nest commands in runFlow.
SUPPORTED = {"assertNotVisible", "assertVisible", "eraseText", "extendedWaitUntil",
             "hideKeyboard", "inputText", "launchApp", "openLink", "pressKey",
             "runFlow", "scrollUntilVisible", "setPermissions", "stopApp",
             "takeScreenshot", "tapOn", "waitForAnimationToEnd"}


class FlowShapeError(ValueError):
    pass


class UniqueKeyLoader(yaml.SafeLoader):
    """Reject duplicate keys rather than silently changing an assertion."""

    def construct_mapping(self, node, deep=False):
        keys = [self.construct_object(key, deep=deep) for key, _ in node.value]
        if len(keys) != len(set(keys)):
            raise FlowShapeError("Duplicate YAML mapping keys are not allowed.")
        return super().construct_mapping(node, deep=deep)


def read_flow(path):
    documents = list(yaml.load_all(Path(path).read_text(), Loader=UniqueKeyLoader))
    if len(documents) != 2 or documents[0] != {"appId": APP_ID}:
        raise FlowShapeError("Expected exactly the reviewed appId header and command document.")
    commands = documents[1]
    if not isinstance(commands, list) or not commands:
        raise FlowShapeError("The command document must be a nonempty list.")
    return commands


def validate_commands(commands, *, package_c=False, nested=False):
    if (not package_c and not nested
            and sum(isinstance(item, dict) and "scrollUntilVisible" in item
                    for item in commands) != 1):
        raise FlowShapeError("The common journey requires its one bounded camera-instruction scroll.")
    for index, command in enumerate(commands):
        if isinstance(command, str):
            name, value = command, None
        elif isinstance(command, dict) and len(command) == 1:
            name, value = next(iter(command.items()))
        else:
            raise FlowShapeError("Each command must have one operation.")
        if name in FORBIDDEN or (package_c and name == "launchApp"):
            raise FlowShapeError("State reset, script execution, or C permission regrant is not permitted.")
        if name not in SUPPORTED:
            raise FlowShapeError("An unreviewed command or nested command container was added.")
        if name == "waitForAnimationToEnd":
            # This one visual-stability check is reviewed only for the opened
            # persona picker. Do not admit an unbounded wait or a new container.
            if (package_c or nested or command != PERSONA_SETTLE
                    or not isinstance(value, dict) or type(value.get("timeout")) is not int
                    or sum(isinstance(item, dict) and "waitForAnimationToEnd" in item
                           for item in commands) != 1
                    or index == 0 or index + 2 >= len(commands)
                    or commands[index - 1] != {"tapOn": "Switch workspace. Current: Admin"}
                    or commands[index + 1] != {"tapOn": "Pharmacist"}
                    or commands[index + 2] != {"extendedWaitUntil": {
                        "visible": "Switch workspace. Current: Pharmacist", "timeout": 30000}}):
                raise FlowShapeError("Only the reviewed bounded persona-picker visual wait is supported.")
        if name == "scrollUntilVisible":
            if package_c:
                element = value.get("element") if isinstance(value, dict) else None
                if (isinstance(element, dict)
                        and element.get("text") == CAMERA_SCROLL["scrollUntilVisible"]["element"]["text"]):
                    raise FlowShapeError("The camera-instruction scroll belongs only to the common journey.")
            elif nested:
                # Preserve the existing conditional reveal of the camera button;
                # the new instruction scroll must not hide inside a container.
                if command != OPEN_CAMERA_SCROLL:
                    raise FlowShapeError("Only the existing camera-button scroll may be nested in common.")
            elif (command != CAMERA_SCROLL or type(value.get("timeout")) is not int
                    or value.get("centerElement") is not True
                    or index == 0 or index + 2 != len(commands)
                    or commands[index - 1] != {"tapOn": "Open camera"}
                    or commands[index + 1] != {"extendedWaitUntil": {
                        "visible": "Centre the kiosk QR inside the frame", "timeout": 30000}}):
                raise FlowShapeError("Only the reviewed camera scroll before its unchanged assertion is supported.")
        if name == "setPermissions" and (not package_c or nested or value is None):
            raise FlowShapeError("Only the two top-level C permission boundaries are supported.")
        if name == "runFlow":
            if not isinstance(value, dict) or set(value) != {"when", "commands"}:
                raise FlowShapeError("Only existing inline conditional flows may remain after C expansion.")
            if not isinstance(value["commands"], list) or not value["commands"]:
                raise FlowShapeError("An inline conditional flow must contain commands.")
            validate_commands(value["commands"], package_c=package_c, nested=True)
        if isinstance(value, dict) and FORBIDDEN.intersection(value):
            raise FlowShapeError("An app reset or script option is not permitted.")


def split_journey(common_path, package_c_path):
    common = read_flow(common_path)
    package_c = read_flow(package_c_path)
    if common[-1] != {"runFlow": str(package_c_path)} or len(common) < 2:
        raise FlowShapeError("The common journey must end with its one unconditional C flow.")
    validate_commands(common[:-1])
    validate_commands(package_c, package_c=True)
    boundaries = [index for index, command in enumerate(package_c)
                  if isinstance(command, dict) and "setPermissions" in command]
    if len(boundaries) != 2 or [package_c[index] for index in boundaries] != [DENY, ALLOW]:
        raise FlowShapeError("Expected exactly calendar deny, then calendar allow, without extra options.")
    deny, allow = boundaries
    phases = [common[:-1] + package_c[:deny], package_c[deny + 1:allow], package_c[allow + 1:]]
    if not all(phases):
        raise FlowShapeError("A mandatory native phase is empty.")
    if (phases[0][-1] != {"takeScreenshot": "package-c-dispute-recorded"}
            or phases[1][0] != {"openLink": "frontendmobile://personal-calendar"}
            or phases[1][-1] != {"takeScreenshot": "package-c-calendar-denied"}):
        raise FlowShapeError("The reviewed dispute/denial phase boundaries changed.")
    original = common[:-1] + package_c
    reconstructed = phases[0] + [DENY] + phases[1] + [ALLOW] + phases[2]
    if reconstructed != original:
        raise FlowShapeError("The native command sequence was not preserved exactly.")
    return phases


def run_journey(device, common_path, package_c_path, output_dir):
    if not re.fullmatch(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", device):
        raise FlowShapeError("An exact simulator UDID is required; aliases such as booted are not allowed.")
    phases = split_journey(common_path, package_c_path)
    output = Path(output_dir)
    output.mkdir(parents=True, exist_ok=False)
    phase_paths = []
    for name, commands in zip(PHASE_NAMES, phases):
        path = output / f"{name}.yaml"
        path.write_text(yaml.safe_dump_all([{"appId": APP_ID}, commands], sort_keys=False))
        if read_flow(path) != commands:
            raise FlowShapeError("Generated YAML changed the native command values.")
        phase_paths.append(path)
    manifest = {
        "app_id": APP_ID,
        "source_sha256": {str(path): hashlib.sha256(Path(path).read_bytes()).hexdigest()
                          for path in (common_path, package_c_path)},
        "command_reconstruction": "exact; only two calendar mutations executed by host simctl",
        "phases": [{"name": name, "commands": len(commands),
                    "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}
                   for name, commands, path in zip(PHASE_NAMES, phases, phase_paths)],
    }
    (output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")

    def record(event):
        event = {"at": datetime.now(timezone.utc).isoformat(), **event}
        with (output / "transitions.jsonl").open("a") as stream:
            stream.write(json.dumps(event) + "\n")

    def execute(arguments, *, capture=False):
        record({"command": arguments, "status": "started"})
        try:
            result = subprocess.run(arguments, check=True, text=True,
                                    stdout=subprocess.PIPE if capture else None,
                                    stderr=subprocess.STDOUT if capture else None,
                                    timeout=30 if capture else None)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError) as failure:
            record({"command": arguments, "status": "failed",
                    "returncode": getattr(failure, "returncode", None),
                    "error_type": type(failure).__name__})
            if getattr(failure, "output", None):
                print(failure.output, flush=True)
            raise
        record({"command": arguments, "status": "completed", "returncode": result.returncode})
        if capture and result.stdout:
            print(result.stdout, end="" if result.stdout.endswith("\n") else "\n", flush=True)
        return result

    help_result = execute(["xcrun", "simctl", "help", "privacy"], capture=True)
    (output / "simctl-privacy-help.txt").write_text(help_result.stdout)
    if not re.search(r"(?m)^\s*calendar(?:\s|$)", help_result.stdout):
        raise FlowShapeError("This simulator tool does not advertise the calendar privacy service.")
    # No launchApp, clearState, or permission-setting command is injected into a
    # phase. The existing openLink resumes the installed authenticated app if
    # the OS permission change terminates it. UI observations decide success.
    execute(["maestro", "--device", device, "test", str(phase_paths[0])])
    execute(["xcrun", "simctl", "privacy", device, "revoke", "calendar", APP_ID], capture=True)
    execute(["maestro", "--device", device, "test", str(phase_paths[1])])
    print("IOS_NATIVE_CALENDAR_DENIED_OBSERVED=PASS", flush=True)
    execute(["xcrun", "simctl", "privacy", device, "grant", "calendar", APP_ID], capture=True)
    execute(["maestro", "--device", device, "test", str(phase_paths[2])])
    print("IOS_NATIVE_CALENDAR_REGRANTED_C_JOURNEY=PASS", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("device")
    parser.add_argument("common_flow", type=Path)
    parser.add_argument("package_c_flow", type=Path)
    parser.add_argument("output_directory", type=Path)
    args = parser.parse_args()
    try:
        run_journey(args.device, args.common_flow, args.package_c_flow, args.output_directory)
    except subprocess.CalledProcessError as failure:
        return failure.returncode
    except (FlowShapeError, OSError, yaml.YAMLError, subprocess.TimeoutExpired) as failure:
        print(f"iOS native acceptance stopped: {failure}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
