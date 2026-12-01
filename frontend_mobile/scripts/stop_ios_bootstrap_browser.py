"""Stop only the selected simulator's browser processes after URL consent.

Maestro 2.13 snapshots a background SafariViewService on iOS 26. A stale
service left by URL-consent bootstrap can spend an entire app assertion's
budget in a Safari snapshot. Stop the bootstrap browser before the journey;
leave the app, its data, permissions, and all journey assertions unchanged.
"""

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import subprocess
import sys
import time


BROWSER_BUNDLES = ("com.apple.mobilesafari", "com.apple.SafariViewService")
UDID = re.compile(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")


class BrowserCleanupError(RuntimeError):
    pass


def stop_bootstrap_browser(device, receipt_path):
    if not UDID.fullmatch(device):
        raise BrowserCleanupError("An exact simulator UDID is required.")
    receipt = Path(receipt_path)
    # Each run must leave its own evidence; never overwrite a prior receipt.
    with receipt.open("x"):
        pass

    def record(event):
        with receipt.open("a") as stream:
            stream.write(json.dumps({"at": datetime.now(timezone.utc).isoformat(), **event}) + "\n")

    def execute(arguments, *, may_be_absent=False):
        record({"command": arguments, "status": "started"})
        try:
            result = subprocess.run(arguments, text=True, capture_output=True, timeout=15)
        except (subprocess.TimeoutExpired, OSError) as error:
            record({"command": arguments, "status": "failed", "error_type": type(error).__name__})
            raise
        output = (result.stdout or "") + (result.stderr or "")
        # simctl's documented-by-use absence response is also handled by the
        # pinned Maestro LocalSimulatorUtils. Other failures remain failures.
        absent = (may_be_absent and result.returncode == 3
                  and "domain=NSPOSIXErrorDomain, code=3" in output
                  and "found nothing to terminate" in output.lower())
        status = "already-stopped" if absent else "completed" if result.returncode == 0 else "failed"
        record({"command": arguments, "status": status,
                "returncode": result.returncode, "output": output})
        if result.returncode and not absent:
            raise BrowserCleanupError(f"Simulator browser cleanup failed ({result.returncode}): {output.strip()}")
        return result.stdout

    for bundle in BROWSER_BUNDLES:
        execute(["xcrun", "simctl", "terminate", device, bundle], may_be_absent=True)

    # Termination can settle asynchronously. Check only live PIDs from the
    # selected simulator's launchd; a dormant label is not a running service.
    for attempt in range(11):
        listing = execute(["xcrun", "simctl", "spawn", device, "launchctl", "list"])
        lines = [line for line in listing.splitlines() if line.strip()]
        if not lines or lines[0].split() != ["PID", "Status", "Label"]:
            record({"status": "failed", "error_type": "UnexpectedProcessListing"})
            raise BrowserCleanupError("The simulator process listing could not be verified.")
        running = []
        for line in lines[1:]:
            fields = line.split(None, 2)
            if len(fields) != 3 or (fields[0] != "-" and not fields[0].isdigit()):
                record({"status": "failed", "error_type": "UnexpectedProcessListing"})
                raise BrowserCleanupError("The simulator process listing contains an unrecognized row.")
            if (fields[0].isdigit() and int(fields[0]) > 0
                    and any(bundle in fields[2] for bundle in BROWSER_BUNDLES)):
                running.append({"pid": int(fields[0]), "label": fields[2]})
        if not running:
            record({"status": "browser-stopped", "device": device})
            print("IOS_BOOTSTRAP_BROWSER_STOPPED=PASS", flush=True)
            return
        if attempt == 10:
            record({"status": "failed", "running_browser_processes": running})
            raise BrowserCleanupError("The bootstrap browser is still running; native assertions were not started.")
        time.sleep(1)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("device")
    parser.add_argument("receipt", type=Path)
    args = parser.parse_args()
    try:
        stop_bootstrap_browser(args.device, args.receipt)
    except (BrowserCleanupError, OSError, subprocess.TimeoutExpired) as error:
        print(f"iOS browser preparation stopped: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
