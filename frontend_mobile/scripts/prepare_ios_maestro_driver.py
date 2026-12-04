"""Rebuild the pinned Maestro simulator driver with an inactive-Safari guard.

The CLI and its other resources remain byte-identical. Only the iOS simulator
driver is rebuilt from the exact upstream commit shipped by Maestro 2.13.0.
This is a test-tool correction; no application binary or acceptance flow is
rewritten. A separate installed Safari control must pass before app journeys.
"""

import argparse
from datetime import datetime, timezone
import errno
import hashlib
import http.client
import json
from pathlib import Path, PurePosixPath
import shutil
import socket
import subprocess
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
import zipfile


UPSTREAM_COMMIT = "81492bbb1f57d4aa4745d4b985a422f2c738e211"
ARCHIVE_SHA256 = "c1553705c12c88aff0c1750af9c5c389d7509ed0d1e3f1725ed1911b0c0089c5"
HANDLER_SHA256 = "a76c72181f41ffe5746e1745e1641735ba7cdeb302049e7cfe221494da7d1723"
RETRYABLE_HTTP_STATUS = {408, 429, 500, 502, 503, 504}
RETRYABLE_TRANSPORT_ERRNO = {errno.ECONNRESET, errno.ECONNREFUSED, errno.ETIMEDOUT,
                            errno.ENETUNREACH, errno.EHOSTUNREACH}
SOURCE_PREFIX = f"Maestro-{UPSTREAM_COMMIT}/maestro-ios-xctest-runner/"
RESOURCE_PREFIX = "driver-iPhoneSimulator/"
HANDLER_PATH = "maestro-driver-iosUITests/Routes/Handlers/ViewHierarchyHandler.swift"
OLD_GATE = """        let isRunning = safariWebService.state == .runningForeground || safariWebService.state == .runningBackground
        guard isRunning else {
            return nil
        }
"""
NEW_GATE = """        // A visible hosted Safari controller can be runningForeground while
        // activeAppsInfo lists only its host app. A closed password-saving
        // service can instead remain runningBackground without an active AX
        // window, where snapshotting blocks for a full XCTest timeout.
        // Sample state once: allow foreground or AX-active hosted UI, then
        // retain the upstream foreground/background running-state predicate.
        let safariState = safariWebService.state
        let safariIsActive = XCUIApplication.activeAppsInfo().contains {
            ($0["bundleId"] as? String) == "com.apple.SafariViewService"
        }
        NSLog("[CT_SAFARI_GATE] state=\\(safariState.rawValue) active=\\(safariIsActive)")
        guard safariState == .runningForeground || safariIsActive else {
            return nil
        }
        let isRunning = safariState == .runningForeground || safariState == .runningBackground
        guard isRunning else {
            return nil
        }
"""


def sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def retryable_download_error(error):
    if isinstance(error, urllib.error.HTTPError):
        return error.code in RETRYABLE_HTTP_STATUS
    if isinstance(error, urllib.error.URLError):
        error = error.reason
    if isinstance(error, socket.gaierror):
        # Hosted runner DNS can report EAI_NONAME during a transient outage.
        return error.errno in {socket.EAI_AGAIN, socket.EAI_NONAME}
    if isinstance(error, (TimeoutError, http.client.IncompleteRead, http.client.RemoteDisconnected)):
        return True
    return isinstance(error, OSError) and error.errno in RETRYABLE_TRANSPORT_ERRNO


def download_source(archive):
    url = f"https://codeload.github.com/mobile-dev-inc/Maestro/tar.gz/{UPSTREAM_COMMIT}"
    for attempt, delay in enumerate((2, 4, None), start=1):
        try:
            # Don't append to a failed transfer or expose a partial archive.
            with tempfile.TemporaryDirectory(prefix=".maestro-source-", dir=archive.parent) as directory:
                partial = Path(directory) / archive.name
                with urllib.request.urlopen(url, timeout=30) as response:
                    if response.status != 200:
                        raise ValueError(f"Expected HTTP 200 from pinned Maestro source, got {response.status}.")
                    expected_bytes = response.length
                    with partial.open("xb") as target:
                        shutil.copyfileobj(response, target)
                        # Buffered HTTP reads may return EOF on a shortened
                        # Content-Length body without raising IncompleteRead.
                        if expected_bytes is not None and target.tell() < expected_bytes:
                            raise http.client.IncompleteRead(b"", expected_bytes - target.tell())
                partial.replace(archive)
            return
        except (OSError, http.client.HTTPException) as error:
            if isinstance(error, urllib.error.HTTPError):
                error.close()
            if delay is None or not retryable_download_error(error):
                raise
            print(f"Pinned Maestro source download attempt {attempt} failed ({error}); retrying in {delay}s.",
                  flush=True)
            time.sleep(delay)


def extract_and_patch(archive, destination):
    if sha256(archive) != ARCHIVE_SHA256:
        raise ValueError("The immutable upstream source archive checksum changed.")
    destination.mkdir()
    count = 0
    with tarfile.open(archive, "r:gz") as bundle:
        for member in bundle:
            if not member.name.startswith(SOURCE_PREFIX):
                continue
            relative = PurePosixPath(member.name[len(SOURCE_PREFIX):])
            if relative.is_absolute() or ".." in relative.parts or member.issym() or member.islnk():
                raise ValueError("Unsafe upstream driver source archive member.")
            target = destination.joinpath(*relative.parts)
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
            elif member.isfile():
                target.parent.mkdir(parents=True, exist_ok=True)
                with bundle.extractfile(member) as source, target.open("xb") as output:
                    shutil.copyfileobj(source, output)
                count += 1
            else:
                raise ValueError("Unexpected upstream driver source archive member.")
    handler = destination / HANDLER_PATH
    if count == 0 or sha256(handler) != HANDLER_SHA256:
        raise ValueError("The pinned upstream hierarchy source changed.")
    original = handler.read_text()
    if original.count(OLD_GATE) != 1:
        raise ValueError("The exact upstream Safari gate was not found once.")
    patched = original.replace(OLD_GATE, NEW_GATE)
    handler.write_text(patched)
    return {"source_files": count, "original_handler_sha256": HANDLER_SHA256,
            "patched_handler_sha256": sha256(handler)}


def replace_simulator_resources(lib, resources, backup):
    candidates = []
    for path in lib.glob("*.jar"):
        with zipfile.ZipFile(path) as jar:
            if RESOURCE_PREFIX in jar.namelist():
                candidates.append(path)
    if len(candidates) != 1:
        raise ValueError("Expected exactly one installed Maestro simulator driver resource JAR.")
    jar_path = candidates[0]
    if backup.exists():
        raise ValueError("A previous driver backup must not be overwritten.")
    shutil.copy2(jar_path, backup)
    before_hash = sha256(jar_path)
    new_path = jar_path.with_suffix(".jar.ct-patched")
    unrelated = {}
    with zipfile.ZipFile(jar_path) as original, zipfile.ZipFile(new_path, "x", zipfile.ZIP_DEFLATED) as patched:
        if len(original.namelist()) != len(set(original.namelist())):
            raise ValueError("Duplicate installed JAR entries are not supported.")
        for member in original.infolist():
            if member.filename.startswith(RESOURCE_PREFIX):
                continue
            content = original.read(member)
            unrelated[member.filename] = hashlib.sha256(content).hexdigest()
            patched.writestr(member, content)
        # Java's getResource(sourceDirectory) requires the directory entry.
        patched.writestr(RESOURCE_PREFIX, b"")
        patched.writestr(RESOURCE_PREFIX + "Debug-iphonesimulator/", b"")
        for path in sorted(resources.rglob("*")):
            if path.is_file():
                patched.write(path, RESOURCE_PREFIX + path.relative_to(resources).as_posix())
    with zipfile.ZipFile(new_path) as patched:
        if patched.testzip() is not None:
            raise ValueError("Patched driver JAR integrity check failed.")
        after_unrelated = {name: hashlib.sha256(patched.read(name)).hexdigest()
                           for name in patched.namelist() if not name.startswith(RESOURCE_PREFIX)}
        if after_unrelated != unrelated:
            raise ValueError("A non-simulator Maestro resource changed.")
    new_path.replace(jar_path)
    return {"driver_jar": jar_path.name, "original_jar_sha256": before_hash,
            "patched_jar_sha256": sha256(jar_path), "unchanged_non_simulator_entries": len(unrelated)}


def prepare(lib, output):
    if not lib.is_dir():
        raise ValueError("The installed Maestro library directory is required.")
    output.mkdir()
    receipt = {"upstream_commit": UPSTREAM_COMMIT, "source_archive_sha256": ARCHIVE_SHA256,
               "created_at": datetime.now(timezone.utc).isoformat(), "status": "preparing"}
    receipt_path = output / "receipt.json"

    def save():
        receipt_path.write_text(json.dumps(receipt, indent=2) + "\n")

    def run(command):
        print(json.dumps({"command": command}), flush=True)
        subprocess.run(command, check=True)

    save()
    archive = output / "upstream.tar.gz"
    download_source(archive)
    source = output / "source"
    receipt.update(extract_and_patch(archive, source))
    save()
    derived = output / "derived"
    run(["xcodebuild", "build-for-testing", "-project", str(source / "maestro-driver-ios.xcodeproj"),
         "-scheme", "maestro-driver-ios", "-destination", "generic/platform=iOS Simulator",
         "-derivedDataPath", str(derived), "-disableAutomaticPackageResolution",
         "-onlyUsePackageVersionsFromResolvedFile", "ARCHS=arm64 x86_64"])
    products = derived / "Build/Products"
    configs = list(products.glob("*.xctestrun"))
    if len(configs) != 1:
        raise ValueError("Expected one built upstream test-run configuration.")
    resources = output / "simulator-resources"
    resource_apps = resources / "Debug-iphonesimulator"
    resource_apps.mkdir(parents=True)
    shutil.copy2(configs[0], resources / "maestro-driver-ios-config.xctestrun")
    binaries = {}
    for name in ("maestro-driver-iosUITests-Runner", "maestro-driver-ios"):
        app = products / "Debug-iphonesimulator" / (name + ".app")
        if not app.is_dir():
            raise ValueError(f"The built {name} app is missing.")
        package = resource_apps / (name + ".zip")
        run(["ditto", "-c", "-k", "--keepParent", str(app), str(package)])
        binaries[package.name] = sha256(package)
    receipt["simulator_packages"] = binaries
    receipt.update(replace_simulator_resources(lib, resources, output / "original-driver.jar"))
    receipt["status"] = "patched-driver-installed"
    save()
    print("IOS_MAESTRO_SAFARI_GUARD_INSTALLED=PASS", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("maestro_lib", type=Path)
    parser.add_argument("output", type=Path)
    arguments = parser.parse_args()
    prepare(arguments.maestro_lib.resolve(), arguments.output.resolve())
