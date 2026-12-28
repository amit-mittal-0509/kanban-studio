import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.auth import failed_logins
from app.main import app
from app.middleware import request_log
from app.rate_limit import ai_requests


class AppTestCase(unittest.TestCase):
    """Runs the app (including startup) against a fresh temporary database."""

    def setUp(self) -> None:
        temp_directory = tempfile.TemporaryDirectory()
        self.addCleanup(temp_directory.cleanup)
        self.database_file = Path(temp_directory.name) / "test.sqlite3"
        environment = patch.dict(os.environ, {"DATABASE_PATH": str(self.database_file)})
        environment.start()
        self.addCleanup(environment.stop)
        # Production scrypt cost takes about 0.4s per hash here; hashes record their own cost,
        # so tests can use a cheap one.
        cheap_hashing = patch("app.passwords.SCRYPT_N", 2**4)
        cheap_hashing.start()
        self.addCleanup(cheap_hashing.stop)
        failed_logins.clear()
        ai_requests.clear()
        # Keep request log lines out of the test output; assertLogs still captures them.
        quiet_log = patch.object(request_log, "handlers", [])
        quiet_log.start()
        self.addCleanup(quiet_log.stop)
        self.client = self.enterContext(TestClient(app))

    def new_client(self) -> TestClient:
        return self.enterContext(TestClient(app))

    def sign_in(self, client: TestClient | None = None) -> None:
        response = (client or self.client).post(
            "/api/login", json={"username": "user", "password": "password"}
        )
        self.assertEqual(response.status_code, 200, response.text)
