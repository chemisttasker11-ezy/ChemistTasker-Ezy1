"""Prepare only the reviewed focused iOS entry flow, with unambiguous camera selection."""
import argparse
from pathlib import Path

import yaml

from run_ios_native_acceptance import (
    APP_ID, CAMERA_SCROLL, OPEN_CAMERA_SCROLL, FlowShapeError, read_flow, validate_commands,
)

CAMERA = {"id": "^button$", "text": "^Open camera$", "enabled": True}
PROMPT = {"text": "^Centre the kiosk QR inside the frame$"}
OPEN = {"runFlow": {"when": {"notVisible": "^Open camera$"}, "commands": [OPEN_CAMERA_SCROLL]}}
TAP = {"tapOn": "Open camera"}
PROMPT_WAIT = {"extendedWaitUntil": {"visible": "Centre the kiosk QR inside the frame", "timeout": 30000}}


def scroll(selector):
    return {"scrollUntilVisible": {"element": dict(selector), "direction": "DOWN",
                                   "timeout": 30000, "visibilityPercentage": 100, "centerElement": False}}


def prepare(common_path, output_path):
    common = read_flow(common_path)
    tail = [OPEN, TAP, CAMERA_SCROLL, PROMPT_WAIT, {"runFlow": "/tmp/package-c-acceptance.yaml"}]
    if common[-len(tail):] != tail:
        raise FlowShapeError("Reviewed iOS entry camera steps or Package C boundary changed.")
    validate_commands(common[:-1])
    # Diagnostic hierarchy had three matching labels but only one enabled
    # control with id 'button'. Require the whole control in view, not centering.
    focused = common[:-len(tail)] + [
        {"runFlow": {"when": {"notVisible": dict(CAMERA)}, "commands": [scroll(CAMERA)]}},
        {"extendedWaitUntil": {"visible": dict(CAMERA), "timeout": 30000}},
        {"tapOn": dict(CAMERA)},
        {"runFlow": {"when": {"notVisible": dict(PROMPT)}, "commands": [scroll(PROMPT)]}},
        PROMPT_WAIT,
    ]
    output_path.write_text(yaml.safe_dump_all([{"appId": APP_ID}, focused], sort_keys=False), encoding="utf-8")
    if read_flow(output_path) != focused:
        raise FlowShapeError("Focused iOS flow changed during serialization.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("common", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    prepare(args.common, args.output)
