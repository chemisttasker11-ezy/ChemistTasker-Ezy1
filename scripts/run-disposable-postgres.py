#!/usr/bin/env python3
"""Run Django checks against a private, synthetic PostgreSQL child process.

Install backend/requirements.txt in a virtualenv first. Supply PostgreSQL's bin
directory (initdb, postgres and pg_ctl) and optionally an empty lane-owned
--cluster-dir to preserve the synthetic schema for --keepdb reruns. No Docker,
external database, runtime-specific absolute path, or production settings needed.

Example: python scripts/run-disposable-postgres.py --postgres-bin /opt/pgsql/bin \
    -- test users.test_legal_agreements --keepdb --noinput
"""
import argparse
import atexit
import hashlib
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile


def source_identity(root):
    """Hash the actual tracked and non-ignored source, including local edits."""
    names = subprocess.check_output(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"], cwd=root
    ).split(b"\0")
    digest = hashlib.sha256()
    for raw in sorted(set(name for name in names if name)):
        path = root / os.fsdecode(raw)
        digest.update(raw + b"\0")
        if path.is_symlink():
            digest.update(b"symlink\0" + os.fsencode(os.readlink(path)))
        elif path.is_file():
            digest.update(b"file\0" + path.read_bytes())
        else:
            digest.update(b"deleted\0")
        digest.update(b"\0")
    return digest.hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--postgres-bin", type=Path, required=True)
    parser.add_argument("--cluster-dir", type=Path)
    parser.add_argument("--repo-root", type=Path, help="Optional isolated worktree to test")
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    command = args.command
    if command[:1] == ["--"]:
        command = command[1:]
    if not command or command[0] not in {"test", "migrate", "check", "makemigrations", "showmigrations"}:
        parser.error("Supply a supported, non-production Django test/check command after --.")
    if any(item.startswith("--settings") for item in command):
        parser.error("Settings are fixed to core.postgres_test_settings.")
    root = args.repo_root.resolve() if args.repo_root else Path(__file__).resolve().parents[1]
    cluster = args.cluster_dir.resolve() if args.cluster_dir else Path(tempfile.mkdtemp(prefix="ct-test-pg-"))
    temporary = args.cluster_dir is None
    marker = cluster / "CHEMISTTASKER_SYNTHETIC_TEST_CLUSTER"
    cluster.mkdir(parents=True, exist_ok=True, mode=0o700)
    if any(cluster.iterdir()) and not marker.exists():
        parser.error("Refusing a nonempty directory that was not created by this synthetic runner.")
    marker.touch()
    data = cluster / "data"
    binaries = args.postgres_bin.resolve()
    env = os.environ.copy()
    env.update({
        "APP_ENV": "test", "SECRET_KEY": "ci-only-disposable-postgres-key", "ADMIN_URL": "admin/",
        "FERNET_KEY": "eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHg=",
        "ALLOWED_HOSTS": "testserver,localhost,127.0.0.1", "EMAIL_HOST_USER": "ci@example.test",
        "EMAIL_HOST_PASSWORD": "ci-placeholder", "DEFAULT_FROM_EMAIL": "ci@example.test",
        "EMAIL_BACKEND": "django.core.mail.backends.locmem.EmailBackend", "RECAPTCHA_SECRET_KEY": "ci-placeholder",
        "AZURE_OCR_ENDPOINT": "https://example.test", "AZURE_OCR_KEY": "ci-placeholder",
        "SCRAPINGBEE_API_KEY": "ci-placeholder", "MOBILEMESSAGE_USERNAME": "ci-placeholder",
        "MOBILEMESSAGE_PASSWORD": "ci-placeholder", "MOBILEMESSAGE_SENDER": "ChemistTasker",
        "LOCAL_DB_HOST": "127.0.0.1", "LOCAL_DB_NAME": "chemisttasker_ci",
        "LOCAL_DB_USER": "chemisttasker_ci", "LOCAL_DB_PASSWORD": "",
    })
    if not (data / "PG_VERSION").exists():
        subprocess.run([str(binaries / "initdb"), "-D", str(data), "-U", "chemisttasker_ci",
                        "--auth=trust", "--encoding=UTF8", "--locale=C"], check=True, env=env)
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    env["LOCAL_DB_PORT"] = str(port)
    # All commands and the child server share one process namespace. Disk/WAL
    # bounds do not disable fsync or synchronous commit.
    options = f"-h 127.0.0.1 -p {port} -k '' -c checkpoint_timeout=30s -c max_wal_size=128MB"
    subprocess.run([str(binaries / "pg_ctl"), "-D", str(data), "-l", str(cluster / "postgres.log"),
                    "-o", options, "-w", "start"], check=True, env=env)
    stopped = False

    def stop():
        nonlocal stopped
        if stopped:
            return
        stopped = True
        subprocess.run([str(binaries / "pg_ctl"), "-D", str(data), "-m", "fast", "-w", "stop"],
                       env=env, check=False)
        if temporary:
            shutil.rmtree(cluster, ignore_errors=True)

    atexit.register(stop)
    try:
        import psycopg
        connection = psycopg.connect(dbname="postgres", user="chemisttasker_ci", host="127.0.0.1", port=port)
        connection.autocommit = True
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1 FROM pg_database WHERE datname='chemisttasker_ci'")
            if cursor.fetchone() is None:
                cursor.execute("CREATE DATABASE chemisttasker_ci")
        connection.close()
        head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=root, text=True).strip()
        print(f"SOURCE_HEAD={head} POSTGRES_PORT={port} SYNTHETIC_CLUSTER={cluster}", flush=True)
        print(f"SOURCE_WORKTREE_SHA256={source_identity(root)}", flush=True)
        result = subprocess.run([sys.executable, str(root / "backend/manage.py"), *command,
                                 "--settings=core.postgres_test_settings"], cwd=root, env=env)
        return result.returncode
    finally:
        stop()


if __name__ == "__main__":
    raise SystemExit(main())
