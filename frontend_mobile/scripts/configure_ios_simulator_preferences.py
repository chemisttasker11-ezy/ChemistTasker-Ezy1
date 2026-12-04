"""Bound the disposable simulator's existing password preference preflight.

Only a timed-out idempotent guest command can be retried. An actual command
failure or an unexpected readback still stops acceptance before app launch.
"""

from pathlib import Path
import os
import re
import signal
import subprocess
import sys
import time


TOTAL_DEADLINE_SECONDS = 95.0
COMMAND_TIMEOUT_SECONDS = 40.0
READBACK_RESERVE_SECONDS = 22.0
CLEANUP_TIMEOUT_SECONDS = 1.0
MAX_ATTEMPTS = 2
SIMULATOR_UUID = re.compile(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")


class PreferenceFailure(RuntimeError):
    def __init__(self, message, code=1):
        super().__init__(message)
        self.code = code if 0 < code < 256 else 1


def _signal_group(process, sig):
    try:
        os.killpg(process.pid, sig)
    except ProcessLookupError:
        pass


def _terminate_and_reap(process, cleanup_timeout):
    # A separate process group keeps cleanup away from the CI shell. Kill any
    # remaining host descendants even if their leader exits during TERM grace.
    group_signal_denied = False
    try:
        _signal_group(process, signal.SIGTERM)
    except PermissionError:
        # A denied group TERM does not prevent attempting bounded KILL cleanup.
        group_signal_denied = True
    try:
        process.communicate(timeout=cleanup_timeout)
    except subprocess.TimeoutExpired:
        pass
    try:
        _signal_group(process, signal.SIGKILL)
    except PermissionError:
        group_signal_denied = True
        # Only use normal Popen control of the child we created. This does not
        # authorize signalling any protected members of its host process group.
        try:
            process.kill()
        except PermissionError as error:
            raise PreferenceFailure("Timed-out simctl child could not be killed; refusing to retry.") from error
    try:
        process.communicate(timeout=cleanup_timeout)
    except subprocess.TimeoutExpired as error:
        raise PreferenceFailure("Timed-out simctl process could not be reaped; refusing to retry.") from error
    if group_signal_denied:
        # A signal-zero probe does not deliver a signal. Only ESRCH proves no
        # host group remains; EPERM or a surviving group must block any retry.
        try:
            os.killpg(process.pid, 0)
        except ProcessLookupError:
            return
        except PermissionError as error:
            raise PreferenceFailure("Timed-out simctl group could not be verified; refusing to retry.") from error
        raise PreferenceFailure("Timed-out simctl group still exists; refusing to retry.")


def _run_once(command, timeout, cleanup_timeout, deadline):
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
    try:
        # Process creation also consumes the shared deadline.
        timeout = min(timeout, deadline - time.monotonic() - 2 * cleanup_timeout)
        if timeout <= 0:
            raise subprocess.TimeoutExpired(command, 0)
        stdout, stderr = process.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        _terminate_and_reap(process, cleanup_timeout)
        raise
    return subprocess.CompletedProcess(command, process.returncode, stdout, stderr)


def configure(simulator, receipt, *, total_deadline=TOTAL_DEADLINE_SECONDS,
              command_timeout=COMMAND_TIMEOUT_SECONDS, cleanup_timeout=CLEANUP_TIMEOUT_SECONDS):
    if not SIMULATOR_UUID.fullmatch(simulator):
        raise PreferenceFailure("A single simulator UUID is required for password preferences.", 2)
    receipt = Path(receipt)
    receipt.unlink(missing_ok=True)
    started = time.monotonic()
    deadline = started + total_deadline
    print(f"iOS password preference deadline={total_deadline:g}s simulator={simulator}", flush=True)

    def spawn(operation, arguments, operation_deadline):
        for attempt in range(1, MAX_ATTEMPTS + 1):
            # Reserve both TERM and KILL cleanup waits inside the shared bound.
            remaining = operation_deadline - time.monotonic() - 2 * cleanup_timeout
            if remaining <= 0:
                raise PreferenceFailure(f"Password preference deadline exhausted before {operation}.", 124)
            timeout = min(command_timeout, remaining)
            command = ["xcrun", "simctl", "spawn", simulator, "defaults", operation,
                       "com.apple.WebUI", "AutoFillPasswords", *arguments]
            print(f"defaults {operation} attempt={attempt}/{MAX_ATTEMPTS} timeout={timeout:.3f}s", flush=True)
            try:
                result = _run_once(command, timeout, cleanup_timeout, operation_deadline)
            except subprocess.TimeoutExpired:
                print(f"defaults {operation} attempt={attempt} timed out; host process group terminated and child reaped", flush=True)
                if attempt == MAX_ATTEMPTS:
                    raise PreferenceFailure(f"defaults {operation} timed out on every permitted attempt.", 124)
                continue
            if result.stderr:
                print(result.stderr.decode("utf-8", errors="replace"), end="", file=sys.stderr, flush=True)
            if result.returncode:
                raise PreferenceFailure(f"defaults {operation} failed with exit {result.returncode}; no retry.", result.returncode)
            print(f"defaults {operation} completed elapsed={time.monotonic() - started:.3f}s", flush=True)
            return result.stdout
        raise AssertionError("The bounded preference loop must return or fail.")

    # A cold guest write must not spend the entire budget needed to verify it.
    spawn("write", ["<integer>0</integer>"], deadline - READBACK_RESERVE_SECONDS)
    # Match shell command substitution: remove trailing LF only, not spaces/CR.
    value = spawn("read", [], deadline).decode("utf-8", errors="replace").rstrip("\n")
    evidence = f"simulator={simulator}\ncom.apple.WebUI.AutoFillPasswords={value}\n"
    receipt.write_text(evidence, encoding="utf-8")
    print(evidence, end="", flush=True)
    if value != "0":
        raise PreferenceFailure("Password preference readback must be exactly 0; no retry.")


def main(argv):
    if len(argv) != 2:
        print("Usage: configure_ios_simulator_preferences.py SIMULATOR_UUID RECEIPT", file=sys.stderr)
        return 2
    try:
        configure(*argv)
    except PreferenceFailure as error:
        print(str(error), file=sys.stderr, flush=True)
        return error.code
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
