import base64
import hashlib
import json
import os
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import AsyncMock, patch

from app import backup
from app.middleware import inline_script_hashes
from app.rate_limit import ai_requests
from tests.helpers import AppTestCase


class SecurityHeaderTests(AppTestCase):
    def test_headers_are_set_on_pages_and_api(self) -> None:
        for path in ("/", "/api/hello", "/api/me", "/missing"):
            with self.subTest(path):
                headers = self.client.get(path).headers
                policy = headers["content-security-policy"]
                self.assertIn("default-src 'self'", policy)
                self.assertIn("frame-ancestors 'none'", policy)
                self.assertIn("img-src 'self' data: https://*.googleusercontent.com", policy)
                self.assertNotIn("unsafe-inline", policy)
                self.assertEqual(headers["x-content-type-options"], "nosniff")
                self.assertEqual(headers["referrer-policy"], "same-origin")

    def test_inline_scripts_are_allowed_by_hash_only(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            pages = Path(directory)
            (pages / "nested").mkdir()
            (pages / "index.html").write_text('<script src="/a.js"></script><script>self.x=1</script>', encoding="utf-8")
            (pages / "nested" / "page.html").write_text("<script>\nself.y=2\n</script><script>self.x=1</script>", encoding="utf-8")
            expected = sorted(
                f"'sha256-{base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()}'"
                for script in ("self.x=1", "\nself.y=2\n")
            )
            self.assertEqual(inline_script_hashes(pages), expected)


class HealthTests(AppTestCase):
    def test_health_reports_the_database(self) -> None:
        self.assertEqual(self.client.get("/api/health").json(), {"status": "ok"})
        with patch.dict(os.environ, {"DATABASE_PATH": str(self.database_file.parent)}):
            self.assertEqual(self.client.get("/api/health").status_code, 503)


class RequestLogTests(AppTestCase):
    def test_one_line_per_request_without_secrets(self) -> None:
        self.sign_in()
        with self.assertLogs("pm.requests") as logs:
            self.client.get("/api/boards/board-user?token=secret-value")
            self.client.post("/api/login", json={"username": "user", "password": "wrong-password"})
        board, login = (json.loads(line.split(":", 2)[2]) for line in logs.output)
        self.assertEqual({key: board[key] for key in ("method", "path", "status", "user_id")},
                         {"method": "GET", "path": "/api/boards/board-user", "status": 200, "user_id": "user"})
        self.assertIsInstance(board["duration_ms"], float)
        self.assertEqual((login["path"], login["status"], login["user_id"]), ("/api/login", 401, None))
        text = "\n".join(logs.output)
        for secret in ("secret-value", "wrong-password", self.client.cookies.get("pm_session")):
            self.assertNotIn(secret, text)


class AiRateLimitTests(AppTestCase):
    def test_ai_requests_are_limited_per_user(self) -> None:
        self.sign_in()
        other = self.new_client()
        self.sign_in(other)
        with patch("app.main.complete", AsyncMock(return_value="4")) as complete:
            for _ in range(ai_requests.limit):
                self.assertEqual(self.client.post("/api/ai/connectivity").status_code, 200)
            limited = self.client.post("/api/ai/connectivity")
            self.assertEqual(limited.status_code, 429)
            self.assertGreater(int(limited.headers["retry-after"]), 0)
            self.assertEqual(self.client.post("/api/boards/board-user/ai/chat", json={"message": "hi", "history": []}).status_code, 429)
            self.assertEqual(complete.await_count, ai_requests.limit)

            ai_requests.hits["user"] = [moment - 60 for moment in ai_requests.hits["user"]]
            self.assertEqual(self.client.post("/api/ai/connectivity").status_code, 200)


class BackupTests(AppTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.sign_in()
        self.folder = Path(self.enterContext(tempfile.TemporaryDirectory()))

    def rename_first_column(self, title: str) -> None:
        self.save(lambda board: board["columns"][0].update(title=title))

    def board_and_events(self) -> tuple[list, list]:
        return self.board()["columns"], self.client.get("/api/boards/board-user/events").json()["events"]

    def test_restore_brings_back_the_board_and_activity_log(self) -> None:
        self.rename_first_column("Backed up")
        saved = self.board_and_events()
        target = self.folder / "pm.sqlite3"
        backup.backup(target)
        with self.assertRaises(backup.BackupError):
            backup.backup(target)

        self.rename_first_column("Changed later")
        backup.restore(target)
        self.assertEqual(self.board_and_events(), saved)
        self.assertEqual(saved[0][0]["title"], "Backed up")

    def test_restore_migrates_an_older_backup(self) -> None:
        old = self.folder / "old.sqlite3"
        with closing(sqlite3.connect(old)) as connection, connection:
            for statements in backup.MIGRATIONS[:-1]:
                for statement in statements:
                    connection.execute(statement)
            connection.execute(f"PRAGMA user_version = {len(backup.MIGRATIONS) - 1}")
        backup.restore(old)
        self.sign_in()  # the restored database has no sessions
        with closing(sqlite3.connect(self.database_file)) as connection:
            self.assertEqual(connection.execute("PRAGMA user_version").fetchone()[0], len(backup.MIGRATIONS))
        self.rename_first_column("After restore")
        self.assertEqual(len(self.board_and_events()[1]), 1)

    def test_restore_rejects_bad_files_and_keeps_the_live_data(self) -> None:
        self.rename_first_column("Keep me")
        not_sqlite = self.folder / "notes.sqlite3"
        not_sqlite.write_text("not a database")
        empty = self.folder / "empty.sqlite3"
        sqlite3.connect(empty).close()
        for bad in (not_sqlite, empty, self.folder / "missing.sqlite3"):
            with self.subTest(bad.name), self.assertRaises(backup.BackupError):
                backup.restore(bad)
        self.assertEqual(self.board_and_events()[0][0]["title"], "Keep me")


if __name__ == "__main__":
    unittest.main()
