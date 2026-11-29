"""Compare a local milestone to its frozen Git archive without Git writes."""
import argparse
import hashlib
import os
import tarfile
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("milestone", choices=["m1", "m14", "m2", "m3"])
args = parser.parse_args()
root = Path(__file__).resolve().parent
candidate = root / args.milestone

def sha(content):
    return hashlib.sha256(content).hexdigest()

with tarfile.open(root / "baseline.tar", "r") as archive:
    originals = {
        member.name: sha(archive.extractfile(member).read())
        for member in archive
        if member.isfile()
    }

entries = []
for name, old_hash in originals.items():
    local = candidate / name
    if not local.is_file():
        entries.append(("deleted", name, "-"))
    else:
        new_hash = sha(local.read_bytes())
        if new_hash != old_hash:
            entries.append(("modified", name, new_hash))

skip = {
    "node_modules", "__pycache__", ".git", ".next", ".expo", ".cache", ".vite",
    ".e2e", "coverage", "dist", "target", "build", "test-results", "playwright-report",
}
include = {".py", ".ts", ".tsx", ".mjs", ".cjs", ".js", ".rs", ".json", ".md", ".yml", ".toml", ".yaml"}
for folder, directories, files in os.walk(candidate):
    directories[:] = [name for name in directories if name not in skip]
    for name in files:
        local = Path(folder) / name
        relative = local.relative_to(candidate).as_posix()
        if relative not in originals and local.suffix in include:
            entries.append(("added", relative, sha(local.read_bytes())))

manifest = root / f"{args.milestone}-source-manifest.tsv"
with manifest.open("w", encoding="utf-8", newline="\n") as output:
    output.write("status\tpath\tsha256\n")
    for status, path, hash_value in sorted(entries, key=lambda row: row[1]):
        output.write(f"{status}\t{path}\t{hash_value}\n")
print(f"{args.milestone}: {len(entries)} source changes recorded")
