import os
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from app.database import MIGRATIONS, get_board, initialize_database
from tests.helpers import AppTestCase


class BoardApiTests(AppTestCase):
    def get_document(self) -> dict:
        response = self.client.get("/api/board")
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_database_is_created_with_default_board(self) -> None:
        self.assertTrue(self.database_file.exists())
        self.assertEqual(self.client.get("/api/board").status_code, 401)

        self.sign_in()
        document = self.get_document()
        self.assertEqual(document["user"], {"id": "user", "username": "user"})
        self.assertEqual(
            [column["title"] for column in document["board"]["columns"]],
            ["Backlog", "Selected for Development", "In Progress", "Done"],
        )
        self.assertEqual(document["board"]["cards"], [])

    def test_board_changes_persist_and_preserve_order(self) -> None:
        self.sign_in()
        document = self.get_document()
        columns = document["board"]["columns"]
        columns[0]["title"] = "To do"
        columns.append(
            {"id": "qa", "title": "QA", "position": len(columns)}
        )
        document["board"]["cards"] = [
            {
                "id": "card-1",
                "columnId": "in-progress",
                "title": "Ship the change",
                "details": "Confirm the release.",
                "position": 0,
            }
        ]

        response = self.client.put("/api/board", json=document)

        self.assertEqual(response.status_code, 200, response.text)
        saved = self.get_document()
        self.assertEqual(saved["board"]["columns"][0]["title"], "To do")
        self.assertEqual(saved["board"]["columns"][-1]["id"], "qa")
        self.assertEqual(saved["board"]["cards"][0]["columnId"], "in-progress")
        self.assertEqual(saved["board"]["cards"][0]["position"], 0)

    def test_rejects_invalid_owner_and_card_column(self) -> None:
        self.sign_in()
        document = self.get_document()

        other_user_document = {**document, "user": {"id": "other", "username": "other"}}
        self.assertEqual(self.client.put("/api/board", json=other_user_document).status_code, 403)

        document["board"]["cards"] = [
            {
                "id": "card-1",
                "columnId": "not-on-this-board",
                "title": "Invalid reference",
                "details": "",
                "position": 0,
            }
        ]
        self.assertEqual(self.client.put("/api/board", json=document).status_code, 422)

    def test_nonempty_column_cannot_be_deleted(self) -> None:
        self.sign_in()
        document = self.get_document()
        document["board"]["cards"] = [
            {
                "id": "card-1",
                "columnId": "backlog",
                "title": "Keep this task",
                "details": "",
                "position": 0,
            }
        ]
        self.assertEqual(self.client.put("/api/board", json=document).status_code, 200)

        document = self.get_document()
        document["board"]["columns"] = document["board"]["columns"][1:]
        for position, column in enumerate(document["board"]["columns"]):
            column["position"] = position
        document["board"]["cards"] = []
        response = self.client.put("/api/board", json=document)

        self.assertEqual(response.status_code, 409)
        self.assertIn("still contains cards", response.json()["detail"])
        self.assertEqual(len(self.get_document()["board"]["columns"]), 4)
        self.assertEqual(self.get_document()["board"]["cards"][0]["title"], "Keep this task")

    def test_save_increments_version_and_rejects_stale_version(self) -> None:
        self.sign_in()
        document = self.get_document()
        self.assertEqual(document["board"]["version"], 0)

        document["board"]["columns"][0]["title"] = "First save"
        response = self.client.put("/api/board", json=document)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["board"]["version"], 1)

        document["board"]["columns"][0]["title"] = "Stale save"
        response = self.client.put("/api/board", json=document)
        self.assertEqual(response.status_code, 412)
        self.assertIn("changed elsewhere", response.json()["detail"])
        saved = self.get_document()
        self.assertEqual(saved["board"]["version"], 1)
        self.assertEqual(saved["board"]["columns"][0]["title"], "First save")

    def test_sequential_saves_with_returned_version_succeed(self) -> None:
        self.sign_in()
        document = self.get_document()
        for title in ("One", "Two", "Three"):
            document["board"]["columns"][0]["title"] = title
            response = self.client.put("/api/board", json=document)
            self.assertEqual(response.status_code, 200, response.text)
            document = response.json()
        self.assertEqual(document["board"]["version"], 3)
        self.assertEqual(self.get_document()["board"]["columns"][0]["title"], "Three")

    def test_save_requires_version(self) -> None:
        self.sign_in()
        document = self.get_document()
        del document["board"]["version"]
        self.assertEqual(self.client.put("/api/board", json=document).status_code, 422)


class MigrationTests(unittest.TestCase):
    def test_upgrades_version_1_database_and_keeps_data(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "v1.sqlite3"
            with closing(sqlite3.connect(path)) as connection, connection:
                for statement in MIGRATIONS[0]:
                    connection.execute(statement)
                connection.execute("PRAGMA user_version = 1")
                connection.execute("INSERT INTO users VALUES ('user', 'user')")
                connection.execute("INSERT INTO boards VALUES ('board-user', 'user')")
                connection.execute("""INSERT INTO "columns" VALUES ('todo', 'board-user', 'To do', 0)""")
                connection.execute("INSERT INTO cards VALUES ('card-1', 'todo', 'Keep me', '', 0)")

            with patch.dict(os.environ, {"DATABASE_PATH": str(path)}):
                initialize_database()
                initialize_database()
                board = get_board("user")

            assert board is not None
            self.assertEqual(board["board"]["version"], 0)
            self.assertEqual([column["id"] for column in board["board"]["columns"]], ["todo"])
            self.assertEqual(board["board"]["cards"][0]["title"], "Keep me")
            with closing(sqlite3.connect(path)) as connection:
                self.assertEqual(connection.execute("PRAGMA user_version").fetchone()[0], len(MIGRATIONS))


if __name__ == "__main__":
    unittest.main()
