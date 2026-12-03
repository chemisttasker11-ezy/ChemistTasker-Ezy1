"""Check the disposable Android invoice runner's loopback before any invoice action."""
import os
import re
import subprocess
import sys


APP_CONFIG_PATH = "/api/v1/users/mobile/app-config/"
PORT = "tcp:8000"
HTTP_REQUEST = f"GET {APP_CONFIG_PATH} HTTP/1.0\r\nHost: 127.0.0.1:8000\r\nConnection: close\r\n\r\n"


def checked(args, stage, *, seconds, stdin=None):
    try:
        result = subprocess.run(args, stdin=stdin, capture_output=True, text=True,
                                check=True, timeout=seconds)
    except (OSError, subprocess.SubprocessError) as exc:
        raise RuntimeError(f"Android invoice transport: {stage} failed ({type(exc).__name__}).") from None
    return result.stdout


def verify_transport(serial):
    if not re.fullmatch(r"emulator-[0-9]+", serial):
        raise RuntimeError("Android invoice transport requires a disposable emulator serial.")
    adb = ["adb", "-s", serial]
    host = checked(["curl", "--fail", "--silent", "--noproxy", "*", "--max-time", "5", "--output", "/dev/null",
                    "--write-out", "%{http_code}", f"http://127.0.0.1:8000{APP_CONFIG_PATH}"],
                   "host loopback", seconds=7)
    if host.strip() != "200":
        raise RuntimeError("Android invoice transport: host app config is not HTTP 200.")
    checked([*adb, "wait-for-device"], "ADB readiness", seconds=10)

    def targets():
        entries = checked([*adb, "reverse", "--list"], "ADB reverse listing", seconds=5)
        return [parts[-1] for line in entries.splitlines()
                if len(parts := line.split()) >= 2 and parts[-2] == PORT]

    reverse_targets = targets()
    if not reverse_targets:
        print("Android invoice transport: test mapping missing; restoring it once.", flush=True)
        checked([*adb, "reverse", "--no-rebind", PORT, PORT], "ADB reverse restore", seconds=5)
        reverse_targets = targets()
    if reverse_targets != [PORT]:
        raise RuntimeError("Android invoice transport: expected exactly one matching ADB reverse mapping.")

    # subprocess.run(input=...) closes stdin immediately after writing. Toybox
    # propagates that EOF as a TCP half-close that ADB reverse may tear down
    # before the HTTP reply. Keep the write end open until the bounded probe ends.
    read_fd, write_fd = os.pipe()
    with os.fdopen(read_fd, "rb") as source, os.fdopen(write_fd, "wb") as request:
        request.write(HTTP_REQUEST.encode("ascii"))
        request.flush()
        response = checked([*adb, "shell", "-T", "toybox", "nc", "-w", "4", "-W", "4", "127.0.0.1", "8000"],
                           "emulator loopback", seconds=10, stdin=source)
    status_line = response.partition("\n")[0].rstrip("\r")
    if not re.fullmatch(r"HTTP/1\.[01][ \t]+200(?:[ \t]+.*)?", status_line):
        raise RuntimeError("Android invoice transport: emulator app config is not HTTP 200.")
    print("Android invoice transport: host and emulator app config are reachable.", flush=True)


if __name__ == "__main__":
    try:
        if len(sys.argv) != 2:
            raise RuntimeError("Supply the disposable emulator serial.")
        verify_transport(sys.argv[1])
    except RuntimeError as error:
        raise SystemExit(str(error)) from None
