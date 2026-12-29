import logging
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.auth import failed_logins
from app.main import app
from app.middleware import auth_log, request_log
from app.rate_limit import ai_requests, signups


BOARD_ID = "board-user"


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
        ai_requests.hits.clear()
        signups.hits.clear()
        # Keep log lines out of the test output; assertLogs still captures them. A NullHandler, because
        # with no handler at all Python prints warnings through its last-resort handler.
        for logger in (request_log, auth_log):
            quiet = patch.object(logger, "handlers", [logging.NullHandler()])
            quiet.start()
            self.addCleanup(quiet.stop)
        self.client = self.enterContext(TestClient(app))

    def new_client(self) -> TestClient:
        return self.enterContext(TestClient(app))

    def sign_in(self, client: TestClient | None = None) -> None:
        response = (client or self.client).post(
            "/api/login", json={"username": "user", "password": "password"}
        )
        self.assertEqual(response.status_code, 200, response.text)

    def sign_up(self, username: str, client: TestClient | None = None, name: str | None = None) -> dict:
        response = (client or self.client).post(
            "/api/signup", json={"username": username, "password": "password123", "name": name}
        )
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def board(self, board_id: str = BOARD_ID, client: TestClient | None = None) -> dict:
        response = (client or self.client).get(f"/api/boards/{board_id}")
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def put_board(self, change, board_id: str = BOARD_ID, client: TestClient | None = None, source: str | None = None):
        """Load the board, apply change(update) to the save body, and PUT it. Returns the response."""
        update = editable(self.board(board_id, client))
        change(update)
        return (client or self.client).put(
            f"/api/boards/{board_id}", json=update, params={"source": source} if source else None
        )

    def save(self, change, board_id: str = BOARD_ID, client: TestClient | None = None, source: str | None = None) -> dict:
        response = self.put_board(change, board_id, client, source)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def first_board(self, client: TestClient | None = None) -> str:
        """The first board of the signed-in user's first organization."""
        client = client or self.client
        organization = client.get("/api/orgs").json()["organizations"][0]["id"]
        return client.get(f"/api/orgs/{organization}/boards").json()["boards"][0]["id"]




def editable(board: dict) -> dict:
    """The PUT body for a board returned by GET /api/boards/{id}."""
    return {"version": board["version"], "columns": board["columns"], "cards": board["cards"]}


def card(id: str, column: str, title: str, position: int, details: str = "", **fields) -> dict:
    return {"id": id, "columnId": column, "title": title, "details": details, "position": position,
            "assigneeId": None, "priority": "medium", "dueDate": None, **fields}
