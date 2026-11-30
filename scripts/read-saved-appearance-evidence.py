#!/usr/bin/env python3
"""Read immutable saved CI evidence as data; never run artifact code or alter references."""
import base64
import binascii
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import struct
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import zipfile
import zlib

REPOSITORY = "chemisttasker11-ezy/ChemistTasker-Ezy1"
SOURCE = "e4c05826fbd1c3cb68f79b7a0da4b07bdce66897"
RUN = 46414445560
JOB = 141833444838
ARTIFACT = 15376661179
ARCHIVE_SIZE = 114502970
ARCHIVE_SHA = "e7182fdfc9785b2c5246d64613af98167fb2f833ef7a203e94f70515a1ea304d"
REFERENCE_ARTIFACT = 15376575760
REFERENCE_SIZE = 3959350
REFERENCE_SHA = "3f786c29edd83cb6e5ff98f5d12dd37f5295e3b49bf43fba2617726227045512"
REPORT = "test-results/appearance-diagnostic.json"
REPORT_PATH = "frontend_web/e2e/" + REPORT
PREFIX = "CT_APPEARANCE_PNG_V1 "
READBACK = "CT_APPEARANCE_READBACK_V1 "
TITLE = re.compile(r"(invoices|invoice-review|pharmacy-overview|pharmacy-settings|chat|shift-filters) (light|dark) (390|1440)px keeps its appearance")
HEX64 = re.compile(r"[0-9a-f]{64}")
MAX_PNG = 2 * 1024 * 1024
MAX_REPORT = 8 * 1024 * 1024
MAX_LOG = 32 * 1024 * 1024
MAX_TOTAL = 12 * 1024 * 1024
MAX_GROUP = 384 * 1024
CHUNKS_PER_GROUP = 24

class Refusal(Exception):
    pass

def require(condition, code):
    if not condition:
        raise Refusal(code)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def emit(value, prefix=READBACK):
    print(prefix + json.dumps(value, separators=(",", ":"), ensure_ascii=True), flush=True)

def canonical_base64(value):
    require(isinstance(value, str) and len(value) <= ((MAX_PNG + 2) // 3) * 4 and len(value) % 4 == 0, "BASE64_SIZE")
    try:
        raw = base64.b64decode(value, validate=True)
    except (ValueError, binascii.Error):
        raise Refusal("BASE64_INVALID")
    require(len(raw) <= MAX_PNG and base64.b64encode(raw).decode("ascii") == value, "BASE64_CANONICAL")
    return raw

def png_dimensions(raw):
    require(45 <= len(raw) <= MAX_PNG and raw[:8] == b"\x89PNG\r\n\x1a\n", "PNG_SIGNATURE")
    require(raw[8:16] == b"\x00\x00\x00\rIHDR" and raw[-12:] == b"\x00\x00\x00\x00IEND\xaeB\x60\x82", "PNG_CHUNKS")
    require(zlib.crc32(raw[12:29]) & 0xffffffff == int.from_bytes(raw[29:33], "big"), "PNG_HEADER_CRC")
    width, height = struct.unpack(">II", raw[16:24])
    depths = {0: (1, 2, 4, 8, 16), 2: (8, 16), 3: (1, 2, 4, 8), 4: (8, 16), 6: (8, 16)}
    require(raw[24] in depths.get(raw[25], ()) and raw[26:28] == b"\0\0" and raw[28] <= 1, "PNG_FORMAT")
    require(0 < width <= 8192 and 0 < height <= 8192 and width * height <= 16 * 1024 * 1024, "PNG_DIMENSIONS")
    return width, height

def safe_member(name):
    require(isinstance(name, str) and 0 < len(name) <= 600 and "\\" not in name
            and not any(ord(c) < 32 or ord(c) == 127 for c in name), "ARCHIVE_PATH")
    parts = PurePosixPath(name).parts
    require(not name.startswith("/") and ":" not in name and parts
            and all(part not in ("", ".", "..") for part in parts)
            and "/".join(parts) == name, "ARCHIVE_PATH")
    return name

def zip_member(archive, name, maximum):
    safe_member(name)
    entries = archive.infolist()
    require(len(entries) <= 10000, "ARCHIVE_ENTRY_LIMIT")
    matches = [item for item in entries if item.filename == name]
    require(len(matches) == 1, "ARCHIVE_MEMBER_COUNT")
    item = matches[0]
    mode = stat.S_IFMT(item.external_attr >> 16)
    require(not item.is_dir() and mode in (0, stat.S_IFREG) and not item.flag_bits & 1
            and 0 <= item.file_size <= maximum, "ARCHIVE_MEMBER_TYPE_OR_SIZE")
    with archive.open(item) as stream:
        data = stream.read(maximum + 1)
    require(len(data) == item.file_size and len(data) <= maximum, "ARCHIVE_MEMBER_SIZE")
    return data

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def download(suffix, output, maximum, token):
    url = "https://api.github.com/repos/" + REPOSITORY + suffix
    opener = urllib.request.build_opener(NoRedirect)
    for attempt in range(4):
        headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
                   "User-Agent": "ChemistTasker-immutable-appearance-readback"}
        if attempt == 0:
            headers["Authorization"] = "Bearer " + token
        try:
            response = opener.open(urllib.request.Request(url, headers=headers), timeout=60)
        except urllib.error.HTTPError as error:
            if error.code not in (301, 302, 303, 307, 308):
                raise Refusal("HTTP_STATUS_" + str(error.code))
            target = urllib.parse.urlsplit(error.headers.get("Location", ""))
            require(target.scheme == "https" and not target.username and not target.password
                    and target.port in (None, 443) and not target.fragment
                    and (target.hostname == "objects.githubusercontent.com"
                         or str(target.hostname).endswith(".blob.core.windows.net")
                         or str(target.hostname).endswith(".actions.githubusercontent.com")), "REDIRECT_HOST")
            url = target.geturl()
            continue
        with response:
            digest, size = hashlib.sha256(), 0
            while True:
                chunk = response.read(min(1024 * 1024, maximum + 1 - size))
                if not chunk:
                    break
                size += len(chunk)
                require(size <= maximum, "DOWNLOAD_SIZE")
                digest.update(chunk)
                output.write(chunk)
            output.seek(0)
            return size, digest.hexdigest()
    raise Refusal("REDIRECT_LIMIT")

def api(suffix, token):
    output = io.BytesIO()
    download(suffix, output, 1024 * 1024, token)
    return json.loads(output.getvalue().decode("utf-8"))

def failures(report):
    require(isinstance(report, dict) and isinstance(report.get("config"), dict), "REPORT_SHAPE")
    root = report["config"].get("rootDir", "")
    require(isinstance(root, str) and root.replace("\\", "/").endswith("/frontend_web/e2e"), "REPORT_ROOT")
    selected, visited = {}, 0
    def walk(suites, depth=0):
        nonlocal visited
        require(isinstance(suites, list) and depth <= 8, "REPORT_DEPTH")
        for suite in suites:
            visited += 1
            require(isinstance(suite, dict) and visited <= 256, "REPORT_NODES")
            for spec in suite.get("specs", []):
                visited += 1
                require(isinstance(spec, dict) and visited <= 256, "REPORT_NODES")
                title = spec.get("title", "")
                match = TITLE.fullmatch(title) if isinstance(title, str) else None
                if spec.get("file") != "frontend-appearance.spec.mjs" or not match:
                    continue
                for test in spec.get("tests", []):
                    if (test.get("projectName"), test.get("status"), test.get("expectedStatus")) != ("chromium", "unexpected", "passed"):
                        continue
                    results = test.get("results", [])
                    require(isinstance(results, list) and results, "REPORT_RESULTS")
                    result = results[-1]
                    require(result.get("status") in ("failed", "timedOut", "interrupted")
                            and type(result.get("retry")) is int and 0 <= result["retry"] <= 10, "REPORT_FINAL_RETRY")
                    require(title not in selected and len(selected) < 24, "REPORT_FIXTURE_COUNT")
                    selected[title] = {"stem": "-".join(match.groups()), "width": int(match[3]), "result": result}
            if "suites" in suite:
                walk(suite["suites"], depth + 1)
    walk(report.get("suites"))
    require(selected, "NO_FAILED_FIXTURES")
    return selected

def validate_stream(log, report_bytes, archive, reference_lookup=None):
    selected = failures(json.loads(report_bytes))
    manifest, summary = None, None
    images, identities, framing = [], {}, []
    for line_number, line in enumerate(log.decode("utf-8").splitlines(), 1):
        at = line.find(PREFIX)
        if at < 0:
            continue
        before = line[:at].strip()
        if before and not re.fullmatch(r"\d{4}-\d\d-\d\dT[0-9:.]+Z", before):
            require(len(framing) < 256, "UNFRAMED_RECORD_LIMIT")
            framing.append(line_number)
            continue
        require(len(line) < 20000, "LOG_RECORD_SIZE")
        row = json.loads(line[at + len(PREFIX):])
        require(isinstance(row, dict), "LOG_RECORD_SHAPE")
        kind = row.get("type")
        if kind == "MANIFEST":
            require(manifest is None and not images and summary is None, "MANIFEST_ORDER")
            require(row.get("source_sha") == SOURCE and str(row.get("run_id")) == str(RUN)
                    and str(row.get("run_attempt")) == "1" and row.get("report_path") == REPORT_PATH
                    and row.get("report_sha256") == sha(report_bytes) and row.get("final_retry_only") is True
                    and row.get("failed_fixtures") == len(selected)
                    and row.get("reference_capture_sha") == "25ef200f0c32b2b6fc764a4d05a648b604038794", "MANIFEST_IDENTITY")
            manifest = row
        elif kind == "BEGIN":
            require(manifest is not None and summary is None, "IMAGE_ORDER")
            fixture = selected.get(row.get("fixture"))
            require(fixture is not None and row.get("kind") in ("expected", "actual", "diff"), "IMAGE_FIXTURE")
            require(row.get("source_sha") == SOURCE and str(row.get("run_id")) == str(RUN)
                    and str(row.get("run_attempt")) == "1" and row.get("retry") == fixture["result"]["retry"], "IMAGE_SOURCE")
            require(type(row.get("bytes")) is int and 45 <= row["bytes"] <= MAX_PNG
                    and row.get("encoding") == "base64" and type(row.get("chunks")) is int
                    and row["chunks"] == (((row["bytes"] + 2) // 3) * 4 + 12287) // 12288
                    and HEX64.fullmatch(str(row.get("sha256", ""))), "IMAGE_BOUNDS")
            identity = sha((SOURCE + ":" + fixture["stem"] + ":" + str(row["retry"]) + ":" + row["kind"] + ":" + row["sha256"]).encode())
            require(row.get("id") == identity and identity not in identities and len(images) < 72, "IMAGE_ID")
            current = {"meta": row, "chunks": {}, "arrival": [], "end": None}
            images.append(current)
            identities[identity] = current
        elif kind == "CHUNK":
            current = identities.get(row.get("id"))
            require(manifest is not None and summary is None and current is not None
                    and type(row.get("index")) is int and 0 <= row["index"] < current["meta"]["chunks"], "CHUNK_INDEX")
            index = row["index"]
            # Even identical duplicate records are refused: no ambiguity is hidden.
            require(index not in current["chunks"], "DUPLICATE_CHUNK")
            data = row.get("data")
            require(isinstance(data, str) and 0 < len(data) <= 12288 and len(data) % 4 == 0, "CHUNK_SIZE")
            current["chunks"][index] = data
            current["arrival"].append(index)
        elif kind == "END":
            current = identities.get(row.get("id"))
            require(manifest is not None and summary is None and current is not None
                    and current["end"] is None, "END_ORDER")
            require(all(row.get(key) == current["meta"][key] for key in ("id", "sha256", "chunks", "bytes")), "END_IDENTITY")
            current["end"] = row
        elif kind == "SUMMARY":
            require(manifest is not None and summary is None, "SUMMARY_ORDER")
            summary = row
        else:
            raise Refusal("INCOMPLETE_OR_UNKNOWN_DIAGNOSTIC")
    require(manifest is not None and summary is not None and all(image["end"] for image in images), "INCOMPLETE_STREAM")
    expected = {(title, kind) for title in selected for kind in ("expected", "actual", "diff")}
    require({(image["meta"]["fixture"], image["meta"]["kind"]) for image in images} == expected
            and len(images) == len(expected), "MISSING_IMAGE")
    total = sum(image["meta"]["bytes"] for image in images)
    require(summary.get("complete") is True and summary.get("errors") == 0 and summary.get("omitted_images") == 0
            and summary.get("emitted_images") == len(images) and summary.get("emitted_bytes") == total
            and summary.get("failed_fixtures") == len(selected) and total <= MAX_TOTAL, "INCOMPLETE_SUMMARY")

    report_pngs = None
    recovery = []
    def expected_from_artifact(meta, fixture):
        nonlocal report_pngs
        if report_pngs is None:
            report_pngs, scanned = {}, 0
            entries = [item for item in archive.infolist()
                       if re.fullmatch(r"playwright-report/data/[0-9a-f]{40}\.png", item.filename)]
            require(len(entries) <= 512, "REPORT_PNG_COUNT")
            for item in entries:
                require(item.file_size <= MAX_PNG, "REPORT_PNG_SIZE")
                scanned += item.file_size
                require(scanned <= 64 * 1024 * 1024, "REPORT_PNG_TOTAL")
                raw = zip_member(archive, item.filename, MAX_PNG)
                require(hashlib.sha1(raw).hexdigest() + ".png" == PurePosixPath(item.filename).name, "REPORT_PNG_NAME_HASH")
                png_dimensions(raw)
                report_pngs.setdefault(sha(raw), (raw, item.filename))
        if meta["sha256"] in report_pngs:
            raw, member = report_pngs[meta["sha256"]]
            return raw, {"origin": "verified appearance artifact PNG", "artifact_id": ARTIFACT, "member": member}
        require(reference_lookup is not None, "RECOVERY_IMAGE_NOT_FOUND")
        raw, member = reference_lookup(fixture["stem"])
        return raw, {"origin": "verified same-run approved-main reference", "artifact_id": REFERENCE_ARTIFACT, "member": member}

    for image in images:
        meta, observed = image["meta"], image["chunks"]
        fixture = selected[meta["fixture"]]
        count = meta["chunks"]
        missing = [index for index in range(count) if index not in observed]
        authoritative, origin = None, {"origin": "complete original diagnostic chunk set"}
        if meta["kind"] == "expected":
            require(meta.get("storage") == "file" and meta.get("path") ==
                    "frontend_web/e2e/frontend-appearance.spec.mjs-snapshots/" + fixture["stem"] + "-chromium-win32.png", "EXPECTED_PATH")
            if missing:
                authoritative, origin = expected_from_artifact(meta, fixture)
        else:
            custom = fixture["width"] == 1440 and fixture["stem"].startswith(("invoices-", "shift-filters-"))
            wanted = ("actual" if meta["kind"] == "actual" else "outside-date-text-diff") if custom else fixture["stem"] + "-" + meta["kind"] + ".png"
            attachments = fixture["result"].get("attachments", [])
            require(isinstance(attachments, list) and len(attachments) <= 32, "REPORT_ATTACHMENTS")
            matches = [item for item in attachments if item.get("name") == wanted and item.get("contentType") == "image/png"]
            require(len(matches) == 1, "REPORT_ATTACHMENT_COUNT")
            if meta.get("storage") == "report_body":
                require(custom and meta.get("attachment_name") == wanted and meta.get("path") == REPORT_PATH, "REPORT_IMAGE_PATH")
                authoritative = canonical_base64(matches[0].get("body"))
                if missing:
                    origin = {"origin": "verified original JSON attachment body", "artifact_id": ARTIFACT,
                              "member": REPORT, "attachment_name": wanted}
            else:
                path = meta.get("path", "")
                attachment_path = matches[0].get("path")
                require(meta.get("storage") == "file" and isinstance(path, str)
                        and path.startswith("frontend_web/e2e/test-results/frontend-appearance-")
                        and isinstance(attachment_path, str)
                        and attachment_path.replace("\\", "/").endswith("/" + path), "ACTUAL_PATH")
                member = safe_member(path[len("frontend_web/e2e/"):])
                require(member.endswith(".png"), "ARTIFACT_IMAGE_TYPE")
                authoritative = zip_member(archive, member, MAX_PNG)
                if missing:
                    origin = {"origin": "verified appearance artifact PNG", "artifact_id": ARTIFACT, "member": member}
        if missing:
            require(authoritative is not None, "RECOVERY_IMAGE_NOT_FOUND")
            raw = authoritative
        else:
            raw = canonical_base64("".join(observed[index] for index in range(count)))
            require(authoritative is None or authoritative == raw, "ARTIFACT_IMAGE_MISMATCH")
        require(len(raw) == meta["bytes"] and sha(raw) == meta["sha256"], "PNG_HASH")
        require(png_dimensions(raw) == (meta.get("width"), meta.get("height"))
                == (fixture["width"], 960), "PNG_VIEWPORT")
        encoded = base64.b64encode(raw).decode("ascii")
        parts = [encoded[index:index + 12288] for index in range(0, len(encoded), 12288)]
        require(len(parts) == count and all(parts[index] == value for index, value in observed.items()), "OBSERVED_CHUNK_MISMATCH")
        reordered = image["arrival"] != sorted(image["arrival"])
        if missing or reordered:
            recovery.append({"image_id": meta["id"], "fixture": meta["fixture"], "kind": meta["kind"],
                             "sha256": meta["sha256"], "missing_original_log_indices": missing,
                             "unique_chunks_reordered": reordered, **origin})
        image["records"] = [meta] + [{"type": "CHUNK", "id": meta["id"], "index": index, "data": data}
                                     for index, data in enumerate(parts)] + [image["end"]]
    return manifest, summary, images, {"events": recovery, "unframed_prefix_lines": framing,
                                      "original_chunk_stream_complete": not any(event["missing_original_log_indices"] for event in recovery)}

def prepare(output):
    token = os.environ.get("GH_TOKEN", "")
    reader_sha = os.environ.get("GITHUB_SHA", "")
    require(token and re.fullmatch(r"[0-9a-f]{40}", reader_sha), "READER_IDENTITY")
    run = api("/actions/runs/" + str(RUN), token)
    job = api("/actions/jobs/" + str(JOB), token)
    artifact = api("/actions/artifacts/" + str(ARTIFACT), token)
    require(run.get("id") == RUN and run.get("head_sha") == SOURCE and run.get("run_attempt") == 1
            and run.get("status") == "completed" and run.get("conclusion") == "failure"
            and run.get("repository", {}).get("full_name") == REPOSITORY, "RUN_IDENTITY")
    require(job.get("id") == JOB and job.get("run_id") == RUN and job.get("head_sha") == SOURCE
            and job.get("name") == "vite-appearance" and job.get("status") == "completed"
            and job.get("conclusion") == "failure", "JOB_IDENTITY")
    steps = {item.get("name"): item.get("conclusion") for item in job.get("steps", [])}
    require(steps.get("Compare the existing mobile and desktop appearance") == "failure"
            and steps.get("Emit bounded failed appearance PNGs for independent review") == "success", "DIAGNOSTIC_STEP")
    require(artifact.get("id") == ARTIFACT and artifact.get("name") == "vite-appearance-artifacts"
            and artifact.get("size_in_bytes") == ARCHIVE_SIZE and artifact.get("digest") == "sha256:" + ARCHIVE_SHA
            and artifact.get("expired") is False and artifact.get("workflow_run", {}).get("id") == RUN
            and artifact.get("workflow_run", {}).get("head_sha") == SOURCE, "ARTIFACT_IDENTITY")
    reference_proof = None
    with tempfile.TemporaryFile() as archive_file, tempfile.TemporaryFile() as log_file, tempfile.TemporaryFile() as reference_file:
        size, digest = download("/actions/artifacts/" + str(ARTIFACT) + "/zip", archive_file, ARCHIVE_SIZE, token)
        require((size, digest) == (ARCHIVE_SIZE, ARCHIVE_SHA), "ARCHIVE_HASH")
        log_size, log_sha = download("/actions/jobs/" + str(JOB) + "/logs", log_file, MAX_LOG, token)
        def reference_lookup(stem):
            nonlocal reference_proof
            if reference_proof is None:
                metadata = api("/actions/artifacts/" + str(REFERENCE_ARTIFACT), token)
                require(metadata.get("id") == REFERENCE_ARTIFACT and metadata.get("name") == "approved-main-appearance-reference"
                        and metadata.get("size_in_bytes") == REFERENCE_SIZE and metadata.get("digest") == "sha256:" + REFERENCE_SHA
                        and metadata.get("expired") is False and metadata.get("workflow_run", {}).get("id") == RUN
                        and metadata.get("workflow_run", {}).get("head_sha") == SOURCE, "REFERENCE_IDENTITY")
                reference_size, reference_sha = download("/actions/artifacts/" + str(REFERENCE_ARTIFACT) + "/zip", reference_file, REFERENCE_SIZE, token)
                require((reference_size, reference_sha) == (REFERENCE_SIZE, REFERENCE_SHA), "REFERENCE_HASH")
                reference_proof = {"artifact_id": REFERENCE_ARTIFACT, "bytes": reference_size, "sha256": reference_sha}
            member = stem + "-chromium-win32.png"
            with zipfile.ZipFile(reference_file) as reference:
                return zip_member(reference, member, MAX_PNG), member
        with zipfile.ZipFile(archive_file) as archive:
            report_bytes = zip_member(archive, REPORT, MAX_REPORT)
            manifest, summary, images, recovery = validate_stream(log_file.read(), report_bytes, archive, reference_lookup)
    output = Path(output)
    output.mkdir(parents=True, exist_ok=False)
    matrix = []
    provenance = {"source_sha": SOURCE, "original_run_id": RUN, "original_job_id": JOB,
                  "artifact_id": ARTIFACT, "archive_bytes": size, "archive_sha256": digest,
                  "report_sha256": sha(report_bytes), "log_bytes": log_size, "log_sha256": log_sha,
                  "reader_sha": reader_sha, "png_origin": "original diagnostic PNG bytes; any artifact recovery is recorded in the index"}
    for image in images:
        meta, records = image["meta"], image["records"]
        chunks = records[1:-1]
        for start in range(0, len(chunks), CHUNKS_PER_GROUP):
            part = chunks[start:start + CHUNKS_PER_GROUP]
            if start == 0:
                part = [records[0]] + part
            if start + CHUNKS_PER_GROUP >= len(chunks):
                part = part + [records[-1]]
            group = f"{len(matrix):03d}"
            require(len(matrix) < 128, "GROUP_COUNT")
            document = {"group": group, **provenance, "image_id": meta["id"],
                        "image_sha256": meta["sha256"], "records": part}
            data = json.dumps(document, separators=(",", ":"), ensure_ascii=True).encode()
            require(len(data) <= MAX_GROUP, "GROUP_SIZE")
            (output / (group + ".json")).write_bytes(data)
            matrix.append({"group": group, "sha256": sha(data)})
    stats = json.loads(report_bytes).get("stats", {})
    test_counts = {key: stats.get(key) for key in ("expected", "unexpected", "flaky", "skipped")}
    require(all(type(value) is int and 0 <= value <= 256 for value in test_counts.values())
            and test_counts["unexpected"] == summary["failed_fixtures"], "REPORT_COUNTS")
    index = {"type": "INDEX", **provenance, "original_manifest": manifest, "original_summary": summary,
             "groups": matrix, "images": [image["meta"] for image in images],
             "transport_recovery": recovery, "reference_archive": reference_proof, "test_counts": test_counts}
    emit(index)
    (output / "index.json").write_text(json.dumps(index, separators=(",", ":")), encoding="utf-8")
    output_path = os.environ.get("GITHUB_OUTPUT")
    require(bool(output_path), "MISSING_JOB_OUTPUT")
    with open(output_path, "a", encoding="utf-8") as stream:
        stream.write("matrix=" + json.dumps({"include": matrix}, separators=(",", ":")) + "\n")

def emit_group(directory, group, expected_sha):
    require(re.fullmatch(r"\d{3}", group) and 0 <= int(group) < 128 and HEX64.fullmatch(expected_sha), "GROUP_ARGUMENT")
    root = Path(directory).resolve(strict=True)
    path = root / (group + ".json")
    require(not path.is_symlink() and path.is_file() and path.resolve().parent == root
            and path.stat().st_size <= MAX_GROUP, "GROUP_FILE")
    with path.open("rb") as stream:
        data = stream.read(MAX_GROUP + 1)
    require(len(data) <= MAX_GROUP and sha(data) == expected_sha, "GROUP_HASH")
    document = json.loads(data)
    require(document.get("group") == group and document.get("source_sha") == SOURCE
            and document.get("original_run_id") == RUN and document.get("original_job_id") == JOB
            and document.get("artifact_id") == ARTIFACT and document.get("archive_sha256") == ARCHIVE_SHA
            and document.get("reader_sha") == os.environ.get("GITHUB_SHA"), "GROUP_PROVENANCE")
    records = document.get("records")
    require(isinstance(records, list) and 1 <= len(records) <= CHUNKS_PER_GROUP + 2
            and all(isinstance(row, dict) and row.get("type") in ("BEGIN", "CHUNK", "END")
                    and row.get("id") == document.get("image_id") for row in records), "GROUP_RECORDS")
    emit({"type": "GROUP_BEGIN", "group": group, "group_sha256": expected_sha,
          "source_sha": SOURCE, "original_run_id": RUN, "original_job_id": JOB,
          "image_id": document["image_id"], "image_sha256": document["image_sha256"],
          "reader_sha": document["reader_sha"], "record_count": len(records)})
    for row in records:
        emit(row, PREFIX)
    emit({"type": "GROUP_END", "group": group, "group_sha256": expected_sha, "record_count": len(records)})

def self_test():
    raw = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=")
    require(png_dimensions(raw) == (1, 1) and canonical_base64(base64.b64encode(raw).decode()) == raw, "SELF_TEST_VALID")
    bad_cases = [lambda: canonical_base64("AAAA\n"), lambda: png_dimensions(b"bad"),
                 lambda: png_dimensions(raw[:29] + b"\0\0\0\0" + raw[33:]),
                 lambda: safe_member("../outside.png"), lambda: safe_member("/outside.png"),
                 lambda: safe_member("test-results\\outside.png"), lambda: safe_member("test-results//a.png")]
    for check in bad_cases:
        try:
            check()
        except Refusal:
            continue
        raise Refusal("SELF_TEST_ACCEPTED_INVALID_DATA")
    content = io.BytesIO()
    with zipfile.ZipFile(content, "w") as archive:
        archive.writestr(REPORT, b"{}")
    content.seek(0)
    with zipfile.ZipFile(content) as archive:
        require(zip_member(archive, REPORT, 2) == b"{}", "SELF_TEST_ARCHIVE")
        try:
            zip_member(archive, REPORT, 1)
        except Refusal:
            pass
        else:
            raise Refusal("SELF_TEST_ARCHIVE_SIZE")
    # Real PNG bytes and a synthetic final-retry report exercise the exact reader,
    # including duplicate/truncated/tampered records, without any network or UI claim.
    def png_chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xffffffff)
    png = b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", struct.pack(">IIBBBBB", 1440, 960, 8, 0, 0, 0, 0))
    noise = b"".join(hashlib.sha256(str(index).encode()).digest() for index in range(720))
    block = b"".join(b"\0" + noise[row * 1440:(row + 1) * 1440] for row in range(16))
    png += png_chunk(b"IDAT", zlib.compress(block * 60)) + png_chunk(b"IEND", b"")
    title, stem = "invoices light 1440px keeps its appearance", "invoices-light-1440"
    encoded = base64.b64encode(png).decode()
    encoded_chunks = [encoded[index:index + 12288] for index in range(0, len(encoded), 12288)]
    require(len(encoded_chunks) > 1, "SELF_TEST_MULTIPLE_CHUNKS")
    result = {"retry": 2, "status": "failed", "attachments": [
        {"name": name, "contentType": "image/png", "body": encoded} for name in ("actual", "outside-date-text-diff")]}
    report = {"config": {"rootDir": "/synthetic/frontend_web/e2e"}, "suites": [{"specs": [{
        "file": "frontend-appearance.spec.mjs", "title": title, "tests": [{
            "projectName": "chromium", "status": "unexpected", "expectedStatus": "passed", "results": [result]}]}]}]}
    report_bytes = json.dumps(report).encode()
    identity = {"source_sha": SOURCE, "run_id": str(RUN), "run_attempt": "1"}
    rows = [{"type": "MANIFEST", **identity, "report_path": REPORT_PATH,
             "report_sha256": sha(report_bytes), "final_retry_only": True, "failed_fixtures": 1,
             "reference_capture_sha": "25ef200f0c32b2b6fc764a4d05a648b604038794"}]
    for kind in ("expected", "actual", "diff"):
        image_id = sha((SOURCE + ":" + stem + ":2:" + kind + ":" + sha(png)).encode())
        meta = {"type": "BEGIN", "id": image_id, **identity, "fixture": title, "retry": 2,
                "kind": kind, "bytes": len(png), "sha256": sha(png), "width": 1440, "height": 960,
                "encoding": "base64", "chunks": len(encoded_chunks)}
        if kind == "expected":
            meta.update(storage="file", path="frontend_web/e2e/frontend-appearance.spec.mjs-snapshots/" + stem + "-chromium-win32.png")
        else:
            meta.update(storage="report_body", path=REPORT_PATH,
                        attachment_name="actual" if kind == "actual" else "outside-date-text-diff")
        rows.extend([meta, *[{"type": "CHUNK", "id": image_id, "index": index, "data": chunk}
                             for index, chunk in enumerate(encoded_chunks)],
                     {"type": "END", "id": image_id, "sha256": sha(png), "bytes": len(png), "chunks": len(encoded_chunks)}])
    rows.append({"type": "SUMMARY", "complete": True, "errors": 0, "omitted_images": 0,
                 "emitted_images": 3, "emitted_bytes": 3 * len(png), "failed_fixtures": 1})
    def check_stream(candidate, candidate_report=report_bytes, recovery_png=None):
        stream = "\n".join(PREFIX + json.dumps(row) for row in candidate).encode()
        content = io.BytesIO()
        with zipfile.ZipFile(content, "w") as archive:
            archive.writestr(REPORT, candidate_report)
            if recovery_png is not None:
                archive.writestr("playwright-report/data/" + hashlib.sha1(recovery_png).hexdigest() + ".png", recovery_png)
        content.seek(0)
        with zipfile.ZipFile(content) as archive:
            return validate_stream(stream, candidate_report, archive)
    require(len(check_stream(rows)[2]) == 3, "SELF_TEST_STREAM")
    reordered = [*rows[:2], rows[3], rows[2], *rows[4:]]
    require(check_stream(reordered)[3]["events"][0]["unique_chunks_reordered"], "SELF_TEST_REORDER")
    missing = rows[:2] + rows[3:]
    recovered = check_stream(missing, recovery_png=png)
    require(recovered[3]["original_chunk_stream_complete"] is False
            and recovered[3]["events"][0]["missing_original_log_indices"] == [0], "SELF_TEST_RECOVERY")
    try:
        check_stream(missing)
    except Refusal:
        pass
    else:
        raise Refusal("SELF_TEST_RECOVERY_WITHOUT_BYTES")
    corrupt_remaining = [*missing[:2], {**missing[2], "data": "AAAA"}, *missing[3:]]
    try:
        check_stream(corrupt_remaining, recovery_png=png)
    except Refusal as error:
        require(str(error) == "OBSERVED_CHUNK_MISMATCH", "SELF_TEST_PARTIAL_CORRUPTION_PATH")
    else:
        raise Refusal("SELF_TEST_PARTIAL_CORRUPTION_ACCEPTED")
    mutations = [
        [{**rows[0], "source_sha": "0" * 40}, *rows[1:]],
        [*rows[:3], rows[2], *rows[3:]],
        [*rows[:2], {**rows[2], "index": 1}, *rows[3:]],
        [*rows[:2], {**rows[2], "data": "AAAA"}, *rows[3:]],
        rows[:-2] + rows[-1:],
        rows[:-1],
        [*rows[:-1], {**rows[-1], "emitted_images": 2}],
    ]
    for candidate in mutations:
        try:
            check_stream(candidate)
        except Refusal:
            continue
        raise Refusal("SELF_TEST_ACCEPTED_INVALID_STREAM")
    emit({"type": "SELF_TEST", "status": "passed", "network_calls": 0, "invalid_stream_controls": len(mutations),
          "reordered_set_control": True, "verified_artifact_recovery_control": True,
          "missing_recovery_bytes_refused": True, "corrupt_remaining_chunk_refused": True})

def main():
    require(len(sys.argv) >= 2, "COMMAND")
    if sys.argv[1:] == ["self-test"]:
        self_test()
    elif len(sys.argv) == 3 and sys.argv[1] == "prepare":
        prepare(sys.argv[2])
    elif len(sys.argv) == 5 and sys.argv[1] == "emit":
        emit_group(*sys.argv[2:])
    else:
        raise Refusal("COMMAND")

if __name__ == "__main__":
    try:
        main()
    except Refusal as error:
        emit({"type": "ERROR", "code": str(error)})
        sys.exit(1)
    except Exception:
        # No exception bodies, signed URLs, tokens, arbitrary logs or artifact text.
        emit({"type": "ERROR", "code": "READBACK_FAILURE"})
        sys.exit(1)
