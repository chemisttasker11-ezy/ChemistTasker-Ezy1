"""Exercise real Compose env-file resolution and Django parsing without a daemon.

Use CT_COMPOSE_BINARY for an independently verified standalone Compose executable;
otherwise use the installed Docker Compose plugin. Only synthetic inputs are read.
"""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parent.parent
BACKEND_SERVICES = ("web", "migration", "celery_worker", "celery_beat")
LOCATION_LIMITS = {
    "ATTENDANCE_LOCATION_RADIUS_M": "radius_m",
    "ATTENDANCE_LOCATION_MAX_ACCURACY_M": "max_accuracy_m",
    "ATTENDANCE_LOCATION_MAX_AGE_SECONDS": "max_age_seconds",
    "ATTENDANCE_LOCATION_CHALLENGE_MAX_AGE_SECONDS": "challenge_max_age_seconds",
}
SETTINGS_PROBE = """
import json
from unittest.mock import patch
with patch('socket.socket.connect', side_effect=AssertionError('Unexpected service connection')):
    from core import settings
print(json.dumps({
    'location': settings.ATTENDANCE_LOCATION_POLICY,
    'scanner_host': settings.CHAT_CLAMD_HOST,
    'scanner_port': settings.CHAT_CLAMD_PORT,
    'scanner_socket': settings.CHAT_CLAMD_UNIX_SOCKET,
    'scan_timeout': settings.CHAT_SCAN_TIMEOUT_SECONDS,
    'private_root': settings.CHAT_PRIVATE_MEDIA_ROOT,
    'private_azure_container': settings.CHAT_PRIVATE_AZURE_CONTAINER,
    'azure_enabled': settings.USE_AZURE_STORAGE,
}))
"""


class StagingRuntimeConfiguration(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="ct-staging-config-")
        self.addCleanup(temporary.cleanup)
        self.directory = Path(temporary.name)
        self.clean_env = {"PATH": os.environ["PATH"], "DOCKER_CONFIG": temporary.name}
        binary = os.environ.get("CT_COMPOSE_BINARY")
        self.compose = [binary] if binary else ["docker", "compose"]

    def render(self, *, runtime="", integrations=""):
        # Match deploy-staging.sh's four CLI env files. Do not inherit operator
        # values or read local .env files, provider credentials or Docker context.
        files = {
            "staging.secrets.env": (
                "STAGING_DJANGO_SECRET_KEY=disposable-test-only\n"
                "STAGING_POSTGRES_PASSWORD=disposable-test-only\n"
            ),
            "staging.runtime.env": runtime,
            "staging.integrations.env": "RECAPTCHA_SECRET_KEY=disposable-test-only\n" + integrations,
            "staging.web.env": (
                "VITE_Maps_API_KEY=disposable-test-only\n"
                "VITE_RECAPTCHA_SITE_KEY=disposable-test-only\n"
            ),
        }
        command = list(self.compose)
        for name, contents in files.items():
            path = self.directory / name
            path.write_text(contents)
            command.extend(["--env-file", str(path)])
        command.extend([
            "-f", str(ROOT / "docker-compose.staging.yml"),
            "--profile", "workers", "--profile", "release",
            "config", "--format", "json",
        ])
        result = subprocess.run(
            command, env=self.clean_env, cwd=self.directory,
            capture_output=True, text=True, timeout=30,
        )
        if result.returncode:
            self.fail("Actual Compose configuration failed; no resolved environment is printed.")
        return json.loads(result.stdout)

    def settings_result(self, environment):
        # Compose represents unresolved passthrough values as null in config JSON
        # and omits them from the container environment (Compose specification).
        process_env = {**self.clean_env, **{
            key: value for key, value in environment.items() if value is not None
        }, "PYTHONPATH": str(ROOT / "backend"), "PYTHONDONTWRITEBYTECODE": "1"}
        return subprocess.run(
            [sys.executable, "-c", SETTINGS_PROBE], env=process_env,
            cwd=self.directory, capture_output=True, text=True, timeout=30,
        )

    def settings(self, environment):
        result = self.settings_result(environment)
        if result.returncode:
            self.fail("Django rejected the synthetic rendered environment.")
        return json.loads(result.stdout)

    def test_unconfigured_limits_remain_unresolved_and_keep_application_defaults(self):
        services = self.render()["services"]
        for name in BACKEND_SERVICES:
            with self.subTest(service=name):
                environment = services[name]["environment"]
                for key in LOCATION_LIMITS:
                    self.assertIsNone(environment.get(key))
                self.assertEqual(environment["ATTENDANCE_LOCATION_ENABLED"], "False")
        settings = self.settings(services["web"]["environment"])
        self.assertEqual(settings["location"], {
            "enabled": False, **{key: None for key in LOCATION_LIMITS.values()},
        })
        self.assertEqual(settings["scanner_host"], "")
        self.assertEqual(settings["scanner_socket"], "")
        self.assertEqual(settings["scanner_port"], 3310)
        self.assertEqual(settings["scan_timeout"], 20)
        self.assertEqual(settings["private_azure_container"], "")
        self.assertFalse(settings["azure_enabled"])

    def test_explicit_env_file_inputs_reach_all_backend_services_and_parse(self):
        # Reuse isolated attendance test values; these are not operational defaults.
        limits = dict(zip(LOCATION_LIMITS, ("100", "25", "60", "120")))
        runtime = "ATTENDANCE_LOCATION_ENABLED=True\nCHAT_SCAN_TIMEOUT_SECONDS=15\n"
        runtime += "".join(f"{key}={value}\n" for key, value in limits.items())
        integrations = (
            "CHAT_CLAMD_HOST=scanner.synthetic.test\nCHAT_CLAMD_PORT=43310\n"
            "CHAT_CLAMD_UNIX_SOCKET=/run/synthetic-clamd.sock\n"
            "CHAT_PRIVATE_AZURE_CONTAINER=synthetic-private-chat\n"
        )
        services = self.render(runtime=runtime, integrations=integrations)["services"]
        for name in BACKEND_SERVICES:
            with self.subTest(service=name):
                environment = services[name]["environment"]
                for key, value in limits.items():
                    self.assertEqual(environment[key], value)
                self.assertEqual(environment["CHAT_CLAMD_HOST"], "scanner.synthetic.test")
                self.assertEqual(environment["CHAT_CLAMD_UNIX_SOCKET"], "/run/synthetic-clamd.sock")
                self.assertEqual(environment["CHAT_PRIVATE_AZURE_CONTAINER"], "synthetic-private-chat")
        settings = self.settings(services["web"]["environment"])
        self.assertEqual(settings["location"], {
            "enabled": True,
            **{LOCATION_LIMITS[key]: float(value) for key, value in limits.items()},
        })
        self.assertEqual(settings["scanner_port"], 43310)
        self.assertEqual(settings["scan_timeout"], 15)

    def test_explicit_blank_numeric_input_remains_unconfigured(self):
        environment = self.render(runtime="ATTENDANCE_LOCATION_RADIUS_M=\n")["services"]["web"]["environment"]
        self.assertEqual(environment["ATTENDANCE_LOCATION_RADIUS_M"], "")
        settings = self.settings(environment)
        self.assertIsNone(settings["location"]["radius_m"])
        self.assertFalse(settings["location"]["enabled"])

    def test_malformed_numeric_input_is_rejected_by_application_settings(self):
        environment = self.render(runtime="ATTENDANCE_LOCATION_RADIUS_M=not-a-number\n")["services"]["web"]["environment"]
        self.assertEqual(environment["ATTENDANCE_LOCATION_RADIUS_M"], "not-a-number")
        result = self.settings_result(environment)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("ValueError", result.stderr)

    def test_blank_scanner_defaults_remain_valid_without_enabling_location(self):
        environment = self.render(
            runtime="CHAT_SCAN_TIMEOUT_SECONDS=\nATTENDANCE_LOCATION_ENABLED=\n",
            integrations="CHAT_CLAMD_PORT=\n",
        )["services"]["web"]["environment"]
        settings = self.settings(environment)
        self.assertEqual(settings["scanner_port"], 3310)
        self.assertEqual(settings["scan_timeout"], 20)
        self.assertFalse(settings["location"]["enabled"])

    def test_private_volume_is_mapped_only_to_web_and_cleanup_worker(self):
        configuration = self.render(integrations="CHAT_PRIVATE_MEDIA_ROOT=/app/media\n")
        self.assertIn("staging_private_chat_data", configuration["volumes"])
        owners = set()
        for name, service in configuration["services"].items():
            for volume in service.get("volumes", []):
                if volume.get("source") == "staging_private_chat_data":
                    owners.add(name)
                    self.assertEqual(volume["type"], "volume")
                    self.assertEqual(volume["target"], "/app/private_chat_files")
                    self.assertFalse(volume.get("read_only", False))
            if name in BACKEND_SERVICES:
                self.assertEqual(service["environment"]["CHAT_PRIVATE_MEDIA_ROOT"], "/app/private_chat_files")
            else:
                self.assertFalse(any(
                    key.startswith(("CHAT_", "ATTENDANCE_LOCATION_"))
                    for key in service.get("environment", {})
                ))
        self.assertEqual(owners, {"web", "celery_worker"})

    def test_azure_private_container_is_separate_from_public_media_configuration(self):
        environment = self.render(
            runtime="STAGING_USE_AZURE_STORAGE=True\n",
            integrations=(
                "AZURE_ACCOUNT_NAME=syntheticaccount\nAZURE_ACCOUNT_KEY=synthetic-key\n"
                "AZURE_CONTAINER=synthetic-public-media\n"
                "CHAT_PRIVATE_AZURE_CONTAINER=synthetic-private-chat\n"
            ),
        )["services"]["web"]["environment"]
        self.assertNotEqual(environment["AZURE_CONTAINER"], environment["CHAT_PRIVATE_AZURE_CONTAINER"])
        settings = self.settings(environment)
        self.assertTrue(settings["azure_enabled"])
        self.assertEqual(settings["private_azure_container"], "synthetic-private-chat")
        self.assertEqual(settings["private_root"], "/app/private_chat_files")


if __name__ == "__main__":
    unittest.main(verbosity=2)
